'use client';

import React, { useState, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import {
  ArrowLeft,
  Save,
  Download,
  Share2,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Type,
  Square,
  Image as ImageIcon,
  Layout,
  Tag,
  Sparkles,
  Layers,
  Sliders,
  Check,
  Send,
  Upload,
  RotateCcw,
  Palette,
  Loader2,
  CheckCircle2,
  Clock,
  ChevronRight,
  FolderOpen,
} from 'lucide-react';
import { FabricCanvasRef } from '@/components/studio/FabricCanvas';
import { LayerItem, BrandKitDetail, SOCIAL_PRESETS } from '@/lib/studio/fabric-types';
import { StudioTemplateDefinition } from '@/lib/studio/templates-data';
import { DesignConcept } from '@/lib/ai/studio-copilot-types';
import ElementsPanel from '@/components/studio/panels/ElementsPanel';
import TextPanel from '@/components/studio/panels/TextPanel';
import UploadsPanel from '@/components/studio/panels/UploadsPanel';
import LayersPanel from '@/components/studio/panels/LayersPanel';
import PropertiesPanel from '@/components/studio/panels/PropertiesPanel';
import TemplatesPanel from '@/components/studio/panels/TemplatesPanel';
import BrandKitPanel from '@/components/studio/panels/BrandKitPanel';
import AiCopilotPanel from '@/components/studio/panels/AiCopilotPanel';
import ExportModal from '@/components/studio/ExportModal';
import ConfirmModal from '@/components/studio/ConfirmModal';

// Dynamically import FabricCanvas with SSR disabled for Next.js & Cloudflare Worker safety
const DynamicFabricCanvas = dynamic(() => import('@/components/studio/FabricCanvas'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex flex-col items-center justify-center bg-slate-950/60 p-8 text-slate-400">
      <Loader2 className="w-8 h-8 animate-spin text-orange-500 mb-3" />
      <p className="text-sm font-semibold text-slate-300">Initializing Fabric Visual Studio...</p>
      <p className="text-xs text-slate-400 mt-1">Mounting client-side canvas engine</p>
    </div>
  ),
});

interface FabricCanvasPropsWithRef {
  width: number;
  height: number;
  initialCanvasData?: any;
  canvasBg?: string;
  onSelectionChange?: (activeObject: any | null) => void;
  onCanvasModified?: (json: any) => void;
  onLayersChange?: (layers: LayerItem[]) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  brandKit?: BrandKitDetail | null;
  onReady?: (api: FabricCanvasRef) => void;
}

const FabricCanvas = React.forwardRef<FabricCanvasRef, FabricCanvasPropsWithRef>((props, ref) => {
  return (
    <DynamicFabricCanvas
      {...props}
      onReady={(api) => {
        if (typeof ref === 'function') {
          ref(api);
        } else if (ref) {
          (ref as any).current = api;
        }
        props.onReady?.(api);
      }}
    />
  );
});
FabricCanvas.displayName = 'FabricCanvasWrapper';

interface DesignProjectDetail {
  id: string;
  title: string;
  category: string;
  width: number;
  height: number;
  canvasData: string;
  thumbnailUrl: string | null;
  version: number;
}

export default function StudioEditorPage() {
  const router = useRouter();
  const params = useParams();
  const projectId = params?.id as string;

  const canvasRef = useRef<FabricCanvasRef | null>(null);

  // Core state
  const [project, setProject] = useState<DesignProjectDetail | null>(null);
  const [brandKit, setBrandKit] = useState<BrandKitDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty'>('saved');

  // Left Drawer navigation
  const [activeTab, setActiveTab] = useState<'ai' | 'templates' | 'elements' | 'text' | 'uploads' | 'brand' | 'layers'>('ai');
  const [isDrawerOpen, setIsDrawerOpen] = useState(true);

  // Inspector & selection state
  const [activeObject, setActiveObject] = useState<any | null>(null);
  const [layers, setLayers] = useState<LayerItem[]>([]);
  const [canvasBg, setCanvasBg] = useState<string>('#FFFFFF');
  const [workspaceMedia, setWorkspaceMedia] = useState<any[]>([]);

  // History & Zoom state
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [zoomOption, setZoomOption] = useState<number | 'fit'>('fit');
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // In-app Confirmation Modal state
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    description: '',
    confirmLabel: 'Confirm & Apply',
    onConfirm: () => {},
  });

  // Autosave timer ref
  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (projectId) {
      loadProject();
      loadBrandKit();
      loadWorkspaceMedia();
    }
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [projectId]);

  const loadProject = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/studio/projects/${projectId}`);
      if (res.ok) {
        const data = await res.json();
        setProject(data.project);

        if (data.project.canvasData) {
          try {
            const parsed = JSON.parse(data.project.canvasData);
            if (parsed.background) setCanvasBg(parsed.background);
          } catch {
            // default
          }
        }
      } else {
        router.push('/studio');
      }
    } catch (err) {
      console.error('Failed to load project:', err);
      router.push('/studio');
    } finally {
      setIsLoading(false);
    }
  };

  const loadBrandKit = async () => {
    try {
      const res = await fetch('/api/studio/brand-kit');
      if (res.ok) {
        const data = await res.json();
        setBrandKit(data.brandKit);
      }
    } catch (err) {
      console.warn('Brand kit error:', err);
    }
  };

  const loadWorkspaceMedia = async () => {
    try {
      const res = await fetch('/api/media?limit=30&type=image');
      if (res.ok) {
        const data = await res.json();
        setWorkspaceMedia(data.media || []);
      }
    } catch (err) {
      console.warn('Media load error:', err);
    }
  };

  // Debounced Autosave to Cloudflare R2 / Neon Database
  const handleCanvasModified = (canvasJSON: any) => {
    setSaveStatus('dirty');
    setProject((prev) => (prev ? { ...prev, canvasData: JSON.stringify(canvasJSON) } : null));

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }

    autosaveTimerRef.current = setTimeout(async () => {
      setSaveStatus('saving');
      try {
        const serialized = JSON.stringify(canvasJSON);
        await fetch(`/api/studio/projects/${projectId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ canvasData: serialized }),
        });
        setSaveStatus('saved');
      } catch (err) {
        console.error('Autosave error:', err);
        setSaveStatus('dirty');
      }
    }, 1200);
  };

  // Update Title
  const handleTitleChange = async (newTitle: string) => {
    if (!project) return;
    const trimmed = newTitle.trim() || 'Untitled Design';
    setProject({ ...project, title: trimmed });

    try {
      await fetch(`/api/studio/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
    } catch (err) {
      console.error('Title update error:', err);
    }
  };

  // Switch Dimensions Preset
  const handleSelectPresetDimensions = (presetKey: string) => {
    const preset = SOCIAL_PRESETS[presetKey];
    if (!preset || !project) return;

    setConfirmModal({
      isOpen: true,
      title: 'Switch Social Dimensions',
      description: `Switch dimensions to ${preset.label} (${preset.width}×${preset.height}px)? All layout elements will be intelligently scaled.`,
      confirmLabel: 'Resize Canvas',
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        if (canvasRef.current) {
          canvasRef.current.resizeCanvas(preset.width, preset.height);
        }

        setProject((prev) =>
          prev
            ? {
                ...prev,
                width: preset.width,
                height: preset.height,
                category: preset.category,
              }
            : null
        );

        try {
          await fetch(`/api/studio/projects/${projectId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              width: preset.width,
              height: preset.height,
              category: preset.category,
            }),
          });
        } catch (err) {
          console.error('Preset dimension change error:', err);
        }
      },
    });
  };

  // Apply Pre-made Template Blueprint
  const handleApplyTemplate = (tmpl: StudioTemplateDefinition) => {
    setConfirmModal({
      isOpen: true,
      title: 'Apply Social Template',
      description: `Apply "${tmpl.title}"? This will replace your current artboard layout with the selected blueprint.`,
      confirmLabel: 'Apply Template',
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        if (canvasRef.current && tmpl.canvasData) {
          await canvasRef.current.loadFromJSON(tmpl.canvasData);
          const bg = tmpl.canvasData.background || (tmpl.canvasData as any).backgroundColor || '#FFFFFF';
          setCanvasBg(bg);
          const currentJSON = canvasRef.current.getCanvasJSON() || tmpl.canvasData;
          setProject((prev) => (prev ? { ...prev, canvasData: JSON.stringify(currentJSON) } : null));
          handleCanvasModified(currentJSON);
        }
      },
    });
  };

  // Apply AI Generated Concept
  const handleApplyConcept = (concept: DesignConcept) => {
    setConfirmModal({
      isOpen: true,
      title: 'Apply AI Design Concept',
      description: `Apply the "${concept.name}" concept? This will load the AI-generated layout, typography, and colors onto your artboard.`,
      confirmLabel: 'Apply Concept',
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        if (canvasRef.current && concept.canvasData) {
          await canvasRef.current.loadFromJSON(concept.canvasData);
          const bg = concept.canvasData.background || (concept.canvasData as any).backgroundColor || '#0F172A';
          setCanvasBg(bg);
          const currentJSON = canvasRef.current.getCanvasJSON() || concept.canvasData;
          setProject((prev) => (prev ? { ...prev, canvasData: JSON.stringify(currentJSON) } : null));
          handleCanvasModified(currentJSON);
        }
      },
    });
  };

  // Apply Brand Kit
  const handleApplyBrandKit = () => {
    if (!brandKit || !canvasRef.current) return;
    canvasRef.current.applyBrandKit(brandKit);
    if (brandKit.backgroundColor) setCanvasBg(brandKit.backgroundColor);
  };

  // Insert Logo
  const handleInsertLogo = async (logoUrl: string) => {
    if (!canvasRef.current) return;
    await canvasRef.current.insertLogo(logoUrl);
  };

  if (isLoading || !project) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin text-orange-500 mb-2" />
        <span className="ml-3 text-sm font-medium">Loading PostNexa Design Project...</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-slate-100 overflow-hidden font-sans">
      {/* 1. TOP HEADER & STUDIO TOOLBAR */}
      <header className="h-14 border-b border-slate-800 bg-slate-900/90 backdrop-blur-md px-4 flex items-center justify-between flex-shrink-0 z-20 select-none">
        {/* Left: Back & Title */}
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/studio"
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors flex items-center gap-1.5 text-xs font-semibold"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Studio</span>
          </Link>

          <div className="w-[1px] h-5 bg-slate-800" />

          {/* Editable Title */}
          <input
            type="text"
            value={project.title}
            onChange={(e) => setProject({ ...project, title: e.target.value })}
            onBlur={(e) => handleTitleChange(e.target.value)}
            className="bg-transparent font-bold text-sm text-slate-100 hover:bg-slate-800/60 focus:bg-slate-800 px-2 py-1 rounded border border-transparent focus:border-slate-700 outline-none max-w-[200px] sm:max-w-[280px] truncate"
          />

          {/* Format & Dimensions Pill */}
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800/80 border border-slate-700/60 text-[11px] font-mono text-slate-300">
            <span>{project.width}×{project.height}</span>
            <span className="text-slate-400">•</span>
            <span className="text-slate-400 capitalize">{project.category.replace('_', ' ').toLowerCase()}</span>
          </div>

          {/* Autosave Status */}
          <div className="flex items-center gap-1.5 text-xs font-medium pl-1">
            {saveStatus === 'saving' && (
              <span className="flex items-center gap-1 text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-500" />
                <span className="hidden md:inline text-[11px]">Saving...</span>
              </span>
            )}
            {saveStatus === 'saved' && (
              <span className="flex items-center gap-1 text-green-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline text-[11px]">Saved</span>
              </span>
            )}
            {saveStatus === 'dirty' && (
              <span className="flex items-center gap-1 text-amber-400">
                <Clock className="w-3.5 h-3.5" />
                <span className="hidden md:inline text-[11px]">Unsaved</span>
              </span>
            )}
          </div>
        </div>

        {/* Center: Undo / Redo & Zoom */}
        <div className="flex items-center gap-1 bg-slate-950/60 p-1 rounded-xl border border-slate-800">
          <button
            onClick={() => canvasRef.current?.undo()}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => canvasRef.current?.redo()}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="w-[1px] h-4 bg-slate-800 mx-1" />

          {/* Zoom Selector */}
          <select
            value={zoomOption}
            onChange={(e) => {
              const val = e.target.value === 'fit' ? 'fit' : parseFloat(e.target.value);
              setZoomOption(val);
              canvasRef.current?.setZoomScale(val);
            }}
            className="bg-transparent text-xs font-mono font-bold text-slate-300 hover:text-white px-2 py-1 rounded outline-none cursor-pointer"
          >
            <option value="fit" className="bg-slate-900 text-slate-200">Fit Screen</option>
            <option value="0.25" className="bg-slate-900 text-slate-200">25%</option>
            <option value="0.5" className="bg-slate-900 text-slate-200">50%</option>
            <option value="0.75" className="bg-slate-900 text-slate-200">75%</option>
            <option value="1.0" className="bg-slate-900 text-slate-200">100%</option>
            <option value="1.5" className="bg-slate-900 text-slate-200">150%</option>
          </select>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2">
          {brandKit && (
            <button
              onClick={handleApplyBrandKit}
              title="Apply brand colors and typography"
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Apply Brand</span>
            </button>
          )}

          <button
            onClick={() => setIsExportModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white text-xs font-bold shadow-md shadow-orange-950/40 transition-all"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Export & Publish</span>
          </button>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE BODY */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* LEFT TOOL STRIP (Icon-based switcher) */}
        <aside className="w-16 bg-slate-900 border-r border-slate-800 flex flex-col items-center py-4 gap-2 flex-shrink-0 z-10 select-none">
          {[
            { id: 'ai', label: 'AI Copilot', icon: Sparkles },
            { id: 'templates', label: 'Templates', icon: Layout },
            { id: 'elements', label: 'Shapes', icon: Square },
            { id: 'text', label: 'Text', icon: Type },
            { id: 'uploads', label: 'Uploads', icon: Upload },
            { id: 'brand', label: 'Brand Kit', icon: Palette },
            { id: 'layers', label: 'Layers', icon: Layers },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id && isDrawerOpen;
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (activeTab === item.id) {
                    setIsDrawerOpen(!isDrawerOpen);
                  } else {
                    setActiveTab(item.id as any);
                    setIsDrawerOpen(true);
                  }
                }}
                className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-1 transition-all ${
                  isActive
                    ? 'bg-orange-500/15 text-orange-400 border border-orange-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
                title={item.label}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[9px] font-bold tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </aside>

        {/* LEFT TOOL DRAWER (Expandable sub-panel) */}
        {isDrawerOpen && (
          <aside className="w-80 bg-slate-900/95 border-r border-slate-800 flex flex-col flex-shrink-0 overflow-y-auto z-10 shadow-xl transition-all">
            {activeTab === 'ai' && (
              <AiCopilotPanel
                activeObject={activeObject}
                onApplyConcept={handleApplyConcept}
                onUpdateText={(newText) => canvasRef.current?.updateActiveObject({ text: newText })}
                onReplaceImage={(newUrl) => canvasRef.current?.replaceActiveImage(newUrl)}
                onInsertImage={(newUrl) => canvasRef.current?.addImage(newUrl)}
                brandKit={brandKit}
                currentPlatform={project.category}
                canvasWidth={project.width}
                canvasHeight={project.height}
              />
            )}
            {activeTab === 'templates' && <TemplatesPanel onApplyTemplate={handleApplyTemplate} />}
            {activeTab === 'elements' && (
              <ElementsPanel
                onAddShape={(type) => canvasRef.current?.addShape(type)}
                brandPrimary={brandKit?.primaryColor}
                brandAccent={brandKit?.accentColor}
              />
            )}
            {activeTab === 'text' && (
              <TextPanel
                onAddText={(preset) => canvasRef.current?.addText(preset)}
                brandHeadingFont={brandKit?.fontHeading}
                brandBodyFont={brandKit?.fontBody}
              />
            )}
            {activeTab === 'uploads' && (
              <UploadsPanel
                onInsertImage={(url) => canvasRef.current?.addImage(url)}
                workspaceMedia={workspaceMedia}
                onRefreshMedia={loadWorkspaceMedia}
              />
            )}
            {activeTab === 'brand' && (
              <BrandKitPanel
                brandKit={brandKit}
                onApplyBrandKit={handleApplyBrandKit}
                onInsertLogo={handleInsertLogo}
              />
            )}
            {activeTab === 'layers' && (
              <LayersPanel
                layers={layers}
                onReorder={(from, to) => canvasRef.current?.reorderLayer(from, to)}
                onToggleLock={(idx) => canvasRef.current?.toggleLayerLock(idx)}
                onToggleVisibility={(idx) => canvasRef.current?.toggleLayerVisibility(idx)}
                onDeleteLayer={(idx) => canvasRef.current?.deleteLayer(idx)}
              />
            )}
          </aside>
        )}

        {/* CENTER VIEWPORT: INTERACTIVE FABRIC.JS CANVAS */}
        <main className="flex-1 h-full relative overflow-hidden bg-slate-950">
          <FabricCanvas
            ref={canvasRef}
            width={project.width}
            height={project.height}
            initialCanvasData={project.canvasData}
            canvasBg={canvasBg}
            onSelectionChange={(obj) => setActiveObject(obj)}
            onCanvasModified={handleCanvasModified}
            onLayersChange={(newLayers) => setLayers(newLayers)}
            onHistoryChange={(u, r) => {
              setCanUndo(u);
              setCanRedo(r);
            }}
            onReady={(api) => {
              canvasRef.current = api;
            }}
            brandKit={brandKit}
          />
        </main>

        {/* RIGHT PROPERTIES INSPECTOR */}
        <aside className="w-72 bg-slate-900 border-l border-slate-800 flex flex-col flex-shrink-0 overflow-y-auto z-10 select-none">
          <PropertiesPanel
            activeObject={activeObject}
            canvasWidth={project.width}
            canvasHeight={project.height}
            canvasBg={canvasBg}
            onUpdateProps={(props) => canvasRef.current?.updateActiveObject(props)}
            onAlign={(alignment) => canvasRef.current?.alignActiveObject(alignment)}
            onDelete={() => canvasRef.current?.deleteActiveObject()}
            onDuplicate={() => canvasRef.current?.duplicateActiveObject()}
            onChangeCanvasBg={(color) => {
              setCanvasBg(color);
              canvasRef.current?.setBackgroundColor(color);
            }}
            onSelectPresetDimensions={handleSelectPresetDimensions}
            brandKit={brandKit}
          />
        </aside>
      </div>

      {/* EXPORT & PUBLISH MODAL */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        projectTitle={project.title}
        projectId={project.id}
        canvasWidth={project.width}
        canvasHeight={project.height}
        currentCategory={project.category}
        onExportBlob={(fmt, q, m, targetW, targetH) => {
          if (!canvasRef.current) throw new Error('Canvas not ready');
          return canvasRef.current.exportBlob(fmt, q, m, targetW, targetH);
        }}
        onExportDataURL={(fmt, q, m, targetW, targetH) => {
          if (!canvasRef.current) return '';
          return canvasRef.current.exportDataURL(fmt, q, m, targetW, targetH);
        }}
      />
      {/* IN-APP CONFIRMATION MODAL */}
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        description={confirmModal.description}
        confirmLabel={confirmModal.confirmLabel}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}
