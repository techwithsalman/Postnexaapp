'use client';

import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import { fabric } from 'fabric';
import { dataURLtoBlob, calculateFitScale, smartResizeCanvasJSON, smartResizeCanvasObjects, resolveMediaUrl } from '@/lib/studio/canvas-utils';
import { LayerItem, BrandKitDetail } from '@/lib/studio/fabric-types';
import { applyBrandKitToCanvas, insertBrandLogoToCanvas } from '@/lib/studio/brand-applicator';

// Defensive patch for Fabric 5.x stylesToArray bug when text objects have no styles defined
if (typeof window !== 'undefined' && (fabric as any)?.util?.stylesToArray) {
  const origStylesToArray = (fabric as any).util.stylesToArray;
  (fabric as any).util.stylesToArray = function (styles: any, text: any) {
    if (!styles || typeof styles !== 'object') {
      return [];
    }
    try {
      return origStylesToArray.call(this, styles, text);
    } catch {
      return [];
    }
  };
}

export interface FabricCanvasRef {
  addText: (preset?: 'heading' | 'subheading' | 'body' | 'eyebrow') => void;
  addShape: (type: 'rect' | 'circle' | 'triangle' | 'star' | 'line' | 'badge') => void;
  addImage: (url: string) => Promise<void>;
  replaceActiveImage: (url: string) => Promise<void>;
  setBackgroundColor: (color: string) => void;
  setBackgroundImage: (url: string) => Promise<void>;
  updateActiveObject: (props: Record<string, any>) => void;
  deleteActiveObject: () => void;
  duplicateActiveObject: () => void;
  alignActiveObject: (alignment: 'centerH' | 'centerV' | 'left' | 'right' | 'top' | 'bottom') => void;
  reorderLayer: (fromIndex: number, toIndex: number) => void;
  toggleLayerLock: (index: number) => void;
  toggleLayerVisibility: (index: number) => void;
  deleteLayer: (index: number) => void;
  applyBrandKit: (brandKit: BrandKitDetail) => void;
  insertLogo: (logoUrl: string) => Promise<void>;
  loadFromJSON: (json: any) => Promise<void>;
  getCanvasJSON: () => any;
  exportBlob: (
    format?: 'png' | 'jpeg' | 'webp',
    quality?: number,
    multiplier?: number,
    targetPresetWidth?: number,
    targetPresetHeight?: number
  ) => Promise<Blob>;
  exportDataURL: (
    format?: 'png' | 'jpeg' | 'webp',
    quality?: number,
    multiplier?: number,
    targetPresetWidth?: number,
    targetPresetHeight?: number
  ) => string;
  resizeCanvas: (toWidth: number, toHeight: number) => void;
  undo: () => void;
  redo: () => void;
  setZoomScale: (zoom: number | 'fit') => void;
}

interface FabricCanvasProps {
  width: number;
  height: number;
  initialCanvasData?: any;
  canvasBg?: string;
  onSelectionChange?: (activeObject: any | null) => void;
  onCanvasModified?: (json: any) => void;
  onLayersChange?: (layers: LayerItem[]) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  onReady?: (api: FabricCanvasRef) => void;
  brandKit?: BrandKitDetail | null;
}

const FabricCanvas = forwardRef<FabricCanvasRef, FabricCanvasProps>(function FabricCanvas(
  {
    width,
    height,
    initialCanvasData,
    canvasBg = '#FFFFFF',
    onSelectionChange,
    onCanvasModified,
    onLayersChange,
    onHistoryChange,
    onReady,
    brandKit,
  },
  ref
) {
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fabricRef = useRef<fabric.Canvas | null>(null);
  const prevDimensionsRef = useRef<{ width: number; height: number }>({ width, height });

  // Undo / Redo History
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const isHistoryActionRef = useRef<boolean>(false);
  const clipboardRef = useRef<any>(null);

  // Zoom & Viewport scale
  const [scale, setScale] = useState<number>(0.5);
  const [userZoomSetting, setUserZoomSetting] = useState<number | 'fit'>('fit');

  // Customize standard Fabric selection controls
  const customizeObjectControls = (obj: fabric.Object) => {
    if ((obj as any).name === 'background-canvas') {
      obj.selectable = false;
      obj.evented = false;
      return;
    }
    obj.cornerColor = '#3B82F6';
    obj.cornerStrokeColor = '#1D4ED8';
    obj.cornerStyle = 'circle';
    obj.transparentCorners = false;
    obj.cornerSize = 10;
    obj.borderColor = '#3B82F6';
    obj.borderScaleFactor = 2;
    obj.padding = 6;
  };

  // Extract layers from canvas (excluding static background rectangle)
  const syncLayers = () => {
    if (!fabricRef.current) return;
    const objects = fabricRef.current.getObjects().filter((obj: any) => obj.name !== 'background-canvas');
    const layerItems: LayerItem[] = objects.map((obj: any, index: number) => {
      let name = obj.name || '';
      if (!name) {
        if (obj.type === 'textbox' || obj.type === 'text') {
          name = obj.text ? `"${obj.text.slice(0, 18)}..."` : 'Text';
        } else if (obj.type === 'rect') {
          name = obj.rx ? 'Rounded Rectangle' : 'Rectangle';
        } else if (obj.type === 'circle') {
          name = 'Circle';
        } else if (obj.type === 'image') {
          name = 'Image Layer';
        } else if (obj.type === 'polygon') {
          name = 'Star Shape';
        } else {
          name = obj.type.charAt(0).toUpperCase() + obj.type.slice(1);
        }
      }

      return {
        id: obj.id || `layer_${index}`,
        index,
        name,
        type: obj.type,
        visible: obj.visible !== false,
        locked: !!obj.lockMovementX,
        previewColor: obj.fill && typeof obj.fill === 'string' ? obj.fill : undefined,
        previewText: obj.type === 'textbox' ? obj.text : undefined,
      };
    });

    onLayersChange?.(layerItems);
  };

  // Push state to Undo History
  const saveStateToHistory = () => {
    if (!fabricRef.current || isHistoryActionRef.current) return;

    try {
      const json = JSON.stringify(fabricRef.current.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']));
      
      // If we are in the middle of history and a new change happens, truncate forward history
      const newHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
      newHistory.push(json);

      // Keep max 35 history items
      if (newHistory.length > 35) {
        newHistory.shift();
      }

      historyRef.current = newHistory;
      historyIndexRef.current = newHistory.length - 1;

      onHistoryChange?.(historyIndexRef.current > 0, false);
      onCanvasModified?.(fabricRef.current.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']));
      syncLayers();
    } catch (err) {
      console.warn('[saveStateToHistory] Warning:', err);
    }
  };

  // Calculate container scaling
  const updateFitScale = () => {
    if (!containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    if (userZoomSetting === 'fit') {
      const fit = calculateFitScale(width, height, clientWidth, clientHeight, 80);
      setScale(fit);
    } else {
      setScale(userZoomSetting);
    }
  };

  // Initialize Canvas
  useEffect(() => {
    if (!canvasElRef.current) return;

    // Create Fabric instance
    const canvas = new fabric.Canvas(canvasElRef.current, {
      width,
      height,
      backgroundColor: '#FFFFFF',
      preserveObjectStacking: true,
      selection: true,
    });

    fabricRef.current = canvas;
    if (canvasElRef.current) {
      (canvasElRef.current as any).__fabricInstance = canvas;
    }
    if (typeof window !== 'undefined') {
      (window as any).__fabric = canvas;
    }

    // Load initial canvas data if provided
    if (initialCanvasData) {
      try {
        const parsed = typeof initialCanvasData === 'string' ? JSON.parse(initialCanvasData) : JSON.parse(JSON.stringify(initialCanvasData));
        if (Array.isArray(parsed?.objects)) {
          parsed.objects.forEach((obj: any) => {
            if ((obj.type === 'textbox' || obj.type === 'text') && !obj.styles) {
              obj.styles = [];
            }
          });
        }
        const bg = parsed?.background || parsed?.backgroundColor;
        if (bg) {
          parsed.background = bg;
          parsed.backgroundColor = bg;
        }

        isHistoryActionRef.current = true;
        canvas.loadFromJSON(parsed, () => {
          try {
            if (bg) {
              canvas.backgroundColor = bg;
            }
            canvas.getObjects().forEach(customizeObjectControls);
            canvas.renderAll();
            historyRef.current = [JSON.stringify(canvas.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']))];
            historyIndexRef.current = 0;
            onHistoryChange?.(false, false);
            syncLayers();
          } finally {
            isHistoryActionRef.current = false;
          }
        });
      } catch (err) {
        console.warn('Could not parse initial canvas JSON:', err);
        isHistoryActionRef.current = false;
        historyRef.current = [JSON.stringify(canvas.toJSON())];
        historyIndexRef.current = 0;
      }
    } else {
      historyRef.current = [JSON.stringify(canvas.toJSON())];
      historyIndexRef.current = 0;
    }

    // Event listeners
    const handleSelection = () => {
      const active = canvas.getActiveObject();
      onSelectionChange?.(active || null);
    };

    const handleModification = () => {
      saveStateToHistory();
    };

    canvas.on('selection:created', handleSelection);
    canvas.on('selection:updated', handleSelection);
    canvas.on('selection:cleared', () => onSelectionChange?.(null));
    canvas.on('object:modified', handleModification);
    canvas.on('object:added', (e) => {
      if (e.target) customizeObjectControls(e.target);
      handleModification();
    });
    canvas.on('object:removed', handleModification);

    // Initial scale
    updateFitScale();

    // Resize observer for container
    const resizeObserver = new ResizeObserver(() => {
      updateFitScale();
    });
    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    // Global Keyboard Shortcuts
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is currently typing in an input, textarea or active Fabric editing text
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        return;
      }
      const activeObj = canvas.getActiveObject() as any;
      if (activeObj && activeObj.isEditing) {
        return;
      }

      // 1. Delete / Backspace
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (activeObj) {
          e.preventDefault();
          canvas.remove(activeObj);
          canvas.discardActiveObject();
          canvas.renderAll();
        }
      }

      // 2. Undo: Ctrl+Z / Cmd+Z
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoAction();
      }

      // 3. Redo: Ctrl+Y or Ctrl+Shift+Z
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        redoAction();
      }

      // 4. Copy: Ctrl+C / Cmd+C
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (activeObj) {
          e.preventDefault();
          activeObj.clone((cloned: any) => {
            clipboardRef.current = cloned;
          });
        }
      }

      // 5. Paste: Ctrl+V / Cmd+V
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (clipboardRef.current) {
          e.preventDefault();
          clipboardRef.current.clone((clonedObj: any) => {
            canvas.discardActiveObject();
            clonedObj.set({
              left: (clonedObj.left || 0) + 24,
              top: (clonedObj.top || 0) + 24,
              evented: true,
            });
            if (clonedObj.type === 'activeSelection') {
              clonedObj.canvas = canvas;
              clonedObj.forEachObject((obj: any) => {
                canvas.add(obj);
              });
              clonedObj.setCoords();
            } else {
              canvas.add(clonedObj);
            }
            customizeObjectControls(clonedObj);
            canvas.setActiveObject(clonedObj);
            canvas.requestRenderAll();
          });
        }
      }

      // 6. Arrow Key Nudging
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (activeObj) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          if (e.key === 'ArrowUp') activeObj.top = (activeObj.top || 0) - step;
          if (e.key === 'ArrowDown') activeObj.top = (activeObj.top || 0) + step;
          if (e.key === 'ArrowLeft') activeObj.left = (activeObj.left || 0) - step;
          if (e.key === 'ArrowRight') activeObj.left = (activeObj.left || 0) + step;
          activeObj.setCoords();
          canvas.renderAll();
          saveStateToHistory();
        }
      }

      // 7. Escape: Deselect
      if (e.key === 'Escape') {
        canvas.discardActiveObject();
        canvas.renderAll();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      resizeObserver.disconnect();
      if (typeof window !== 'undefined' && (window as any).__fabric === canvas) {
        delete (window as any).__fabric;
      }
      canvas.dispose();
      fabricRef.current = null;
    };
  }, []);

  // Proportional Smart-Resizing when artboard width or height props change
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const prevW = prevDimensionsRef.current.width;
    const prevH = prevDimensionsRef.current.height;

    if (prevW !== width || prevH !== height) {
      smartResizeCanvasObjects(canvas, prevW, prevH, width, height);
      prevDimensionsRef.current = { width, height };
      updateFitScale();
      saveStateToHistory();
    }
  }, [width, height]);

  // Undo Function
  const undoAction = () => {
    const canvas = fabricRef.current;
    if (!canvas || historyIndexRef.current <= 0) return;

    isHistoryActionRef.current = true;
    historyIndexRef.current -= 1;
    const prevState = historyRef.current[historyIndexRef.current];

    canvas.loadFromJSON(JSON.parse(prevState), () => {
      canvas.getObjects().forEach(customizeObjectControls);
      canvas.renderAll();
      isHistoryActionRef.current = false;
      onHistoryChange?.(historyIndexRef.current > 0, historyIndexRef.current < historyRef.current.length - 1);
      syncLayers();
      onCanvasModified?.(canvas.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']));
    });
  };

  // Redo Function
  const redoAction = () => {
    const canvas = fabricRef.current;
    if (!canvas || historyIndexRef.current >= historyRef.current.length - 1) return;

    isHistoryActionRef.current = true;
    historyIndexRef.current += 1;
    const nextState = historyRef.current[historyIndexRef.current];

    canvas.loadFromJSON(JSON.parse(nextState), () => {
      canvas.getObjects().forEach(customizeObjectControls);
      canvas.renderAll();
      isHistoryActionRef.current = false;
      onHistoryChange?.(historyIndexRef.current > 0, historyIndexRef.current < historyRef.current.length - 1);
      syncLayers();
      onCanvasModified?.(canvas.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']));
    });
  };

  // Imperative Handle for Parent Components
  const canvasApi: FabricCanvasRef = {
    // Add Text Presets
    addText: (preset = 'heading') => {
      const canvas = fabricRef.current;
      if (!canvas) return;

      let text = 'Add Heading';
      let fontSize = 56;
      let fontWeight: string | number = '800';
      let fill = brandKit?.secondaryColor || '#1E293B';
      let fontFamily = brandKit?.fontHeading || 'Inter';

      if (preset === 'subheading') {
        text = 'Add an engaging subheading or benefit statement';
        fontSize = 36;
        fontWeight = '600';
        fill = '#475569';
        fontFamily = brandKit?.fontBody || 'Inter';
      } else if (preset === 'body') {
        text = 'Detailed paragraph text explaining your product or offer with compelling clarity.';
        fontSize = 24;
        fontWeight = '400';
        fill = '#64748B';
        fontFamily = brandKit?.fontBody || 'Inter';
      } else if (preset === 'eyebrow') {
        text = 'NEW ANNOUNCEMENT';
        fontSize = 18;
        fontWeight = '800';
        fill = brandKit?.primaryColor || '#F16A21';
        fontFamily = brandKit?.fontHeading || 'Inter';
      }

      const textbox = new fabric.Textbox(text, {
        left: width * 0.1,
        top: height * 0.2,
        width: width * 0.8,
        fontSize,
        fontWeight,
        fontFamily,
        fill,
        lineHeight: 1.2,
        textAlign: 'left',
        role: preset,
      } as any);

      customizeObjectControls(textbox);
      canvas.add(textbox);
      canvas.setActiveObject(textbox);
      canvas.renderAll();
    },

    // Add Shapes
    addShape: (type) => {
      const canvas = fabricRef.current;
      if (!canvas) return;

      const primary = brandKit?.primaryColor || '#F16A21';
      const accent = brandKit?.accentColor || '#FFCE38';
      let shape: fabric.Object;

      if (type === 'rect') {
        shape = new fabric.Rect({
          left: width * 0.3,
          top: height * 0.3,
          width: 300,
          height: 200,
          rx: 16,
          ry: 16,
          fill: primary,
        });
      } else if (type === 'circle') {
        shape = new fabric.Circle({
          left: width * 0.35,
          top: height * 0.35,
          radius: 120,
          fill: accent,
        });
      } else if (type === 'triangle') {
        shape = new fabric.Triangle({
          left: width * 0.35,
          top: height * 0.35,
          width: 240,
          height: 220,
          fill: primary,
        });
      } else if (type === 'star') {
        // 5-point star polygon
        const points = [
          { x: 100, y: 10 },
          { x: 125, y: 70 },
          { x: 190, y: 75 },
          { x: 140, y: 120 },
          { x: 155, y: 180 },
          { x: 100, y: 145 },
          { x: 45, y: 180 },
          { x: 60, y: 120 },
          { x: 10, y: 75 },
          { x: 75, y: 70 },
        ];
        shape = new fabric.Polygon(points, {
          left: width * 0.35,
          top: height * 0.35,
          fill: accent,
          scaleX: 1.2,
          scaleY: 1.2,
        });
      } else if (type === 'line') {
        shape = new fabric.Line([0, 0, 400, 0], {
          left: width * 0.25,
          top: height * 0.4,
          stroke: primary,
          strokeWidth: 4,
        });
      } else {
        // Callout Badge / Button
        shape = new fabric.Rect({
          left: width * 0.3,
          top: height * 0.4,
          width: 260,
          height: 56,
          rx: 28,
          ry: 28,
          fill: primary,
          role: 'badge',
          name: 'cta-badge',
        } as any);
      }

      customizeObjectControls(shape);
      canvas.add(shape);
      canvas.setActiveObject(shape);
      canvas.renderAll();
    },

    // Add Image to Canvas
    addImage: async (url: string) => {
      const canvas = fabricRef.current;
      if (!canvas || !url) return;

      const resolved = resolveMediaUrl(url);
      return new Promise<void>((resolve, reject) => {
        fabric.Image.fromURL(
          resolved,
          (img) => {
            if (!img) {
              reject(new Error('Failed to load image asset.'));
              return;
            }

            // Scale to fit canvas if larger
            const maxDimension = Math.min(width * 0.7, height * 0.7);
            const scaleFactor = Math.min(
              maxDimension / (img.width || 1),
              maxDimension / (img.height || 1),
              1
            );

            img.set({
              left: (width - (img.width || 1) * scaleFactor) / 2,
              top: (height - (img.height || 1) * scaleFactor) / 2,
              scaleX: scaleFactor,
              scaleY: scaleFactor,
            });

            customizeObjectControls(img);
            canvas.add(img);
            canvas.setActiveObject(img);
            canvas.renderAll();
            resolve();
          },
          { crossOrigin: 'anonymous' }
        );
      });
    },

    // Replace Active Image on Canvas (e.g. after background removal)
    replaceActiveImage: async (url: string) => {
      const canvas = fabricRef.current;
      if (!canvas || !url) return;
      const active = canvas.getActiveObject() as any;
      if (!active || active.type !== 'image') return;

      const left = active.left;
      const top = active.top;
      const scaleX = active.scaleX;
      const scaleY = active.scaleY;
      const angle = active.angle;

      const resolved = resolveMediaUrl(url);
      return new Promise<void>((resolve, reject) => {
        fabric.Image.fromURL(
          resolved,
          (img) => {
            if (!img) {
              reject(new Error('Failed to load replacement image.'));
              return;
            }
            img.set({
              left,
              top,
              scaleX,
              scaleY,
              angle,
            });
            customizeObjectControls(img);
            canvas.remove(active);
            canvas.add(img);
            canvas.setActiveObject(img);
            canvas.renderAll();
            saveStateToHistory();
            resolve();
          },
          { crossOrigin: 'anonymous' }
        );
      });
    },

    // Background Color
    setBackgroundColor: (color: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      canvas.backgroundColor = color;
      canvas.renderAll();
      saveStateToHistory();
    },

    // Background Image
    setBackgroundImage: async (url: string) => {
      const canvas = fabricRef.current;
      if (!canvas || !url) return;

      const resolved = resolveMediaUrl(url);
      return new Promise<void>((resolve, reject) => {
        fabric.Image.fromURL(
          resolved,
          (img) => {
            if (!img) {
              reject(new Error('Failed to set background image.'));
              return;
            }
            img.set({
              scaleX: width / (img.width || 1),
              scaleY: height / (img.height || 1),
            });
            canvas.setBackgroundImage(img, () => {
              canvas.renderAll();
              saveStateToHistory();
              resolve();
            });
          },
          { crossOrigin: 'anonymous' }
        );
      });
    },

    // Update Properties of Active Object
    updateActiveObject: (props: Record<string, any>) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject();
      if (!active) return;

      active.set(props);
      active.setCoords();
      canvas.renderAll();
      saveStateToHistory();
    },

    // Delete Active Object
    deleteActiveObject: () => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject();
      if (active) {
        canvas.remove(active);
        canvas.discardActiveObject();
        canvas.renderAll();
      }
    },

    // Duplicate Active Object
    duplicateActiveObject: () => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject();
      if (!active) return;

      active.clone((cloned: any) => {
        canvas.discardActiveObject();
        cloned.set({
          left: (cloned.left || 0) + 30,
          top: (cloned.top || 0) + 30,
          evented: true,
        });
        customizeObjectControls(cloned);
        canvas.add(cloned);
        canvas.setActiveObject(cloned);
        canvas.renderAll();
      });
    },

    // Alignment
    alignActiveObject: (alignment) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject();
      if (!active) return;

      if (alignment === 'centerH') {
        canvas.centerObjectH(active);
      } else if (alignment === 'centerV') {
        canvas.centerObjectV(active);
      } else if (alignment === 'left') {
        active.set('left', 40);
      } else if (alignment === 'right') {
        active.set('left', width - ((active.width || 0) * (active.scaleX || 1)) - 40);
      } else if (alignment === 'top') {
        active.set('top', 40);
      } else if (alignment === 'bottom') {
        active.set('top', height - ((active.height || 0) * (active.scaleY || 1)) - 40);
      }
      active.setCoords();
      canvas.renderAll();
      saveStateToHistory();
    },

    // Reorder Layers
    reorderLayer: (fromIndex: number, toIndex: number) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const objects = canvas.getObjects();
      const obj = objects[fromIndex];
      if (!obj) return;

      obj.moveTo(toIndex);
      canvas.renderAll();
      syncLayers();
      saveStateToHistory();
    },

    // Lock / Unlock Layer
    toggleLayerLock: (index: number) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const objects = canvas.getObjects();
      const obj = objects[index];
      if (!obj) return;

      const isLocked = !obj.lockMovementX;
      obj.set({
        lockMovementX: isLocked,
        lockMovementY: isLocked,
        lockRotation: isLocked,
        lockScalingX: isLocked,
        lockScalingY: isLocked,
        selectable: !isLocked,
      });
      canvas.renderAll();
      syncLayers();
    },

    // Hide / Show Layer
    toggleLayerVisibility: (index: number) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const objects = canvas.getObjects();
      const obj = objects[index];
      if (!obj) return;

      obj.set('visible', !obj.visible);
      canvas.renderAll();
      syncLayers();
      saveStateToHistory();
    },

    // Delete Layer
    deleteLayer: (index: number) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const objects = canvas.getObjects();
      const obj = objects[index];
      if (!obj) return;

      canvas.remove(obj);
      canvas.renderAll();
      syncLayers();
    },

    // Brand Kit 1-Click Applicator
    applyBrandKit: (kit: BrandKitDetail) => {
      const canvas = fabricRef.current;
      if (!canvas || !kit) return;
      applyBrandKitToCanvas(canvas, kit);
      saveStateToHistory();
    },

    // Insert Brand Logo
    insertLogo: async (logoUrl: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      await insertBrandLogoToCanvas(canvas, fabric, logoUrl);
    },

    // Load from JSON
    loadFromJSON: async (json: any) => {
      const canvas = fabricRef.current;
      if (!canvas) return;

      const previousState = canvas.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']);
      const previousBg = canvas.backgroundColor;

      // Ensure history action flag is active during bulk loading to suppress intermediate history/autosave events
      isHistoryActionRef.current = true;

      // Normalize json if string
      let parsed: any;
      try {
        parsed = typeof json === 'string' ? JSON.parse(json) : JSON.parse(JSON.stringify(json));
      } catch (parseErr) {
        isHistoryActionRef.current = false;
        throw new Error('Invalid JSON provided to canvas loader.');
      }

      // Defensive check: ensure every textbox/text object has a valid styles array to prevent Fabric stylesToArray crash
      if (Array.isArray(parsed?.objects)) {
        parsed.objects.forEach((obj: any) => {
          if ((obj.type === 'textbox' || obj.type === 'text') && !obj.styles) {
            obj.styles = [];
          }
        });
      }

      const bg = parsed?.background || parsed?.backgroundColor;
      if (bg) {
        parsed.background = bg;
        parsed.backgroundColor = bg;
      }

      return new Promise<void>((resolve, reject) => {
        try {
          canvas.loadFromJSON(parsed, () => {
            try {
              if (bg) {
                canvas.backgroundColor = bg;
              }
              canvas.getObjects().forEach(customizeObjectControls);
              canvas.renderAll();
              historyRef.current = [JSON.stringify(canvas.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']))];
              historyIndexRef.current = 0;
              onHistoryChange?.(false, false);
              syncLayers();
              resolve();
            } catch (postErr) {
              console.error('[FabricCanvas loadFromJSON callback error]', postErr);
              // Rollback to previous valid state
              canvas.loadFromJSON(previousState, () => {
                canvas.backgroundColor = previousBg;
                canvas.renderAll();
                resolve();
              });
            } finally {
              isHistoryActionRef.current = false;
            }
          });
        } catch (loadErr) {
          isHistoryActionRef.current = false;
          console.error('[FabricCanvas loadFromJSON error]', loadErr);
          canvas.loadFromJSON(previousState, () => {
            canvas.backgroundColor = previousBg;
            canvas.renderAll();
            reject(loadErr);
          });
        }
      });
    },

    // Get Canvas JSON
    getCanvasJSON: () => {
      const canvas = fabricRef.current;
      if (!canvas) return null;
      return canvas.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']);
    },

    // Export as Binary Blob (with optional target social preset scaling)
    exportBlob: async (
      format = 'png',
      quality = 1.0,
      multiplier = 1,
      targetPresetWidth?: number,
      targetPresetHeight?: number
    ) => {
      const canvas = fabricRef.current;
      if (!canvas) throw new Error('Canvas not ready.');

      canvas.discardActiveObject();
      canvas.renderAll();

      const cleanFormat = (format as string) === 'jpg' ? 'jpeg' : format;
      const curW = canvas.getWidth();
      const curH = canvas.getHeight();

      // Direct export if no target preset or target matches current dimensions
      if (
        !targetPresetWidth ||
        !targetPresetHeight ||
        (curW === targetPresetWidth && curH === targetPresetHeight)
      ) {
        const dataUrl = canvas.toDataURL({
          format: cleanFormat,
          quality,
          multiplier,
        });
        return dataURLtoBlob(dataUrl);
      }

      // Export scaled to target preset dimensions without mutating active canvas
      const originalJSON = canvas.toJSON(['id', 'name', 'role', 'rx', 'ry', 'selectable']);
      const resizedJSON = smartResizeCanvasJSON(
        originalJSON,
        curW,
        curH,
        targetPresetWidth,
        targetPresetHeight
      );

      const offscreenEl = document.createElement('canvas');
      offscreenEl.width = targetPresetWidth;
      offscreenEl.height = targetPresetHeight;

      const offscreenCanvas = new fabric.Canvas(offscreenEl, {
        width: targetPresetWidth,
        height: targetPresetHeight,
        backgroundColor: canvas.backgroundColor || '#FFFFFF',
        enableRetinaScaling: false,
      });

      return new Promise<Blob>((resolve, reject) => {
        try {
          offscreenCanvas.loadFromJSON(resizedJSON, () => {
            offscreenCanvas.renderAll();
            const dataUrl = offscreenCanvas.toDataURL({
              format: cleanFormat,
              quality,
              multiplier,
            });
            offscreenCanvas.dispose();
            resolve(dataURLtoBlob(dataUrl));
          });
        } catch (err) {
          offscreenCanvas.dispose();
          reject(err);
        }
      });
    },

    // Export as Data URL (with optional target preset scaling)
    exportDataURL: (
      format = 'png',
      quality = 1.0,
      multiplier = 1,
      targetPresetWidth?: number,
      targetPresetHeight?: number
    ) => {
      const canvas = fabricRef.current;
      if (!canvas) return '';

      canvas.discardActiveObject();
      canvas.renderAll();

      const cleanFormat = (format as string) === 'jpg' ? 'jpeg' : format;
      return canvas.toDataURL({
        format: cleanFormat,
        quality,
        multiplier,
      });
    },

    // Live Smart-Resize of active canvas artboard
    resizeCanvas: (toWidth: number, toHeight: number) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const curW = canvas.getWidth();
      const curH = canvas.getHeight();
      if (curW === toWidth && curH === toHeight) return;

      smartResizeCanvasObjects(canvas, curW, curH, toWidth, toHeight);
      prevDimensionsRef.current = { width: toWidth, height: toHeight };
      updateFitScale();
      saveStateToHistory();
    },

    // Undo
    undo: undoAction,

    // Redo
    redo: redoAction,

    // Set Zoom Scale
    setZoomScale: (zoom: number | 'fit') => {
      setUserZoomSetting(zoom);
      if (zoom === 'fit') {
        if (containerRef.current) {
          const { clientWidth, clientHeight } = containerRef.current;
          setScale(calculateFitScale(width, height, clientWidth, clientHeight, 80));
        }
      } else {
        setScale(zoom);
      }
    },
  };

  useImperativeHandle(ref, () => canvasApi, []);

  useEffect(() => {
    onReady?.(canvasApi);
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex items-center justify-center overflow-hidden bg-slate-950/60 p-4 select-none"
    >
      {/* Scaled Artboard Stage */}
      <div
        style={{
          width: `${width}px`,
          height: `${height}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
          transition: 'transform 0.15s ease-out',
          backgroundColor: canvasBg || '#FFFFFF',
        }}
        className="shadow-2xl rounded-sm ring-1 ring-slate-800"
      >
        <canvas ref={canvasElRef} width={width} height={height} />
      </div>
    </div>
  );
});

export default FabricCanvas;
