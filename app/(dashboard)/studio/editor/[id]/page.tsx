'use client';

import React, { useState, useEffect, useRef } from 'react';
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
  Circle,
  Image as ImageIcon,
  Layout,
  Tag,
  Sparkles,
  Layers,
  ChevronRight,
  Sliders,
  Check,
  Send,
  Upload,
  RotateCcw,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  FileImage,
} from 'lucide-react';
import { SYSTEM_STUDIO_TEMPLATES, StudioTemplateDefinition } from '@/lib/studio/templates-data';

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

interface BrandKitDetail {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  fontHeading: string;
  fontBody: string;
  logoUrl?: string;
}

export default function StudioEditorPage() {
  const router = useRouter();
  const params = useParams();
  const projectId = params?.id as string;

  const [project, setProject] = useState<DesignProjectDetail | null>(null);
  const [brandKit, setBrandKit] = useState<BrandKitDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [activeLeftTab, setActiveLeftTab] = useState<'templates' | 'elements' | 'text' | 'uploads' | 'brand' | 'ai'>('templates');

  // Zoom & Viewport state
  const [zoomLevel, setZoomLevel] = useState(100);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);

  // Editable elements state in artboard
  const [elements, setElements] = useState<any[]>([]);
  const [canvasBg, setCanvasBg] = useState('#FFFFFF');

  // Uploads list from workspace
  const [workspaceMedia, setWorkspaceMedia] = useState<any[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const artboardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (projectId) {
      loadProjectData();
      loadBrandKit();
      loadWorkspaceMedia();
    }
  }, [projectId]);

  const loadProjectData = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/studio/projects/${projectId}`);
      if (res.ok) {
        const data = await res.json();
        setProject(data.project);

        // Parse initial canvas elements
        if (data.project.canvasData) {
          try {
            const parsed = JSON.parse(data.project.canvasData);
            if (Array.isArray(parsed.objects)) {
              setElements(parsed.objects);
            }
            if (parsed.background) {
              setCanvasBg(parsed.background);
            }
          } catch {
            // initial default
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
      console.warn('Brand kit load error:', err);
    }
  };

  const loadWorkspaceMedia = async () => {
    try {
      const res = await fetch('/api/media?limit=20&type=image');
      if (res.ok) {
        const data = await res.json();
        setWorkspaceMedia(data.media || []);
      }
    } catch (err) {
      console.warn('Media library load error:', err);
    }
  };

  // Debounced Autosave
  const triggerAutosave = async (newElements: any[], newBg: string) => {
    setSaveStatus('saving');
    try {
      const serialized = JSON.stringify({
        version: '5.3.0',
        background: newBg,
        objects: newElements,
      });

      await fetch(`/api/studio/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          canvasData: serialized,
        }),
      });

      setSaveStatus('saved');
    } catch (err) {
      console.error('Autosave error:', err);
      setSaveStatus('dirty');
    }
  };

  const handleUpdateTitle = async (newTitle: string) => {
    if (!project) return;
    setProject({ ...project, title: newTitle });
    try {
      await fetch(`/api/studio/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: newTitle }),
      });
    } catch (err) {
      console.error('Title update error:', err);
    }
  };

  // Add Shape Element
  const handleAddShape = (type: 'rect' | 'circle' | 'badge') => {
    const id = `el_${Date.now()}`;
    let newElement: any;

    if (type === 'rect') {
      newElement = {
        id,
        type: 'rect',
        left: 100,
        top: 100,
        width: 300,
        height: 200,
        rx: 16,
        ry: 16,
        fill: brandKit?.primaryColor || '#F16A21',
        opacity: 1,
      };
    } else if (type === 'circle') {
      newElement = {
        id,
        type: 'circle',
        left: 150,
        top: 150,
        radius: 120,
        fill: brandKit?.accentColor || '#FFCE38',
        opacity: 0.9,
      };
    } else {
      newElement = {
        id,
        type: 'badge',
        left: 100,
        top: 80,
        width: 220,
        height: 48,
        rx: 24,
        ry: 24,
        fill: brandKit?.primaryColor || '#F16A21',
        text: 'LIMITED OFFER',
      };
    }

    const updated = [...elements, newElement];
    setElements(updated);
    setSelectedElementId(id);
    triggerAutosave(updated, canvasBg);
  };

  // Add Text Element
  const handleAddText = (role: 'heading' | 'subheading' | 'body') => {
    const id = `el_${Date.now()}`;
    const newElement = {
      id,
      type: 'text',
      role,
      left: 80,
      top: role === 'heading' ? 180 : role === 'subheading' ? 320 : 420,
      width: (project?.width || 1080) - 160,
      text:
        role === 'heading'
          ? 'Enter Your Viral Headline'
          : role === 'subheading'
          ? 'Add an engaging supporting message or key benefit here.'
          : 'Detailed description, call to action, or key bullet points for your audience.',
      fontSize: role === 'heading' ? 56 : role === 'subheading' ? 32 : 22,
      fontWeight: role === 'heading' ? '800' : role === 'subheading' ? '600' : '400',
      fontFamily: role === 'heading' ? brandKit?.fontHeading || 'Inter' : brandKit?.fontBody || 'Inter',
      fill: role === 'heading' ? brandKit?.secondaryColor || '#1E293B' : '#64748B',
      textAlign: 'left',
    };

    const updated = [...elements, newElement];
    setElements(updated);
    setSelectedElementId(id);
    triggerAutosave(updated, canvasBg);
  };

  // Insert image asset into canvas
  const handleAddImage = (imgUrl: string) => {
    const id = `el_${Date.now()}`;
    const newElement = {
      id,
      type: 'image',
      left: 120,
      top: 160,
      width: 400,
      height: 400,
      src: imgUrl,
    };
    const updated = [...elements, newElement];
    setElements(updated);
    setSelectedElementId(id);
    triggerAutosave(updated, canvasBg);
  };

  // Apply Brand Kit
  const handleApplyBrandKit = () => {
    if (!brandKit) return;

    setCanvasBg(brandKit.backgroundColor);
    const updated = elements.map((el) => {
      if (el.role === 'heading') {
        return {
          ...el,
          fill: brandKit.primaryColor,
          fontFamily: brandKit.fontHeading,
        };
      }
      if (el.role === 'subheading' || el.role === 'body') {
        return {
          ...el,
          fill: brandKit.secondaryColor,
          fontFamily: brandKit.fontBody,
        };
      }
      if (el.type === 'rect' || el.type === 'badge') {
        return {
          ...el,
          fill: brandKit.primaryColor,
        };
      }
      if (el.type === 'circle') {
        return {
          ...el,
          fill: brandKit.accentColor,
        };
      }
      return el;
    });

    setElements(updated);
    triggerAutosave(updated, brandKit.backgroundColor);
  };

  // Apply Pre-made Template Blueprint
  const handleApplyTemplate = (tmpl: StudioTemplateDefinition) => {
    if (!confirm(`Apply "${tmpl.title}"? This will replace your current artboard layout.`)) return;

    if (tmpl.canvasData) {
      if (tmpl.canvasData.background) setCanvasBg(tmpl.canvasData.background);
      if (Array.isArray(tmpl.canvasData.objects)) {
        setElements(tmpl.canvasData.objects);
        triggerAutosave(tmpl.canvasData.objects, tmpl.canvasData.background || '#FFFFFF');
      }
    }
  };

  // Export to R2 and Send directly to Post Composer
  const handleExportToComposer = async () => {
    setIsExporting(true);
    try {
      // 1. Create client-side raster snapshot using offscreen canvas
      const width = project?.width || 1080;
      const height = project?.height || 1080;
      const offscreen = document.createElement('canvas');
      offscreen.width = width;
      offscreen.height = height;
      const ctx = offscreen.getContext('2d');

      if (ctx) {
        // Draw background
        ctx.fillStyle = canvasBg;
        ctx.fillRect(0, 0, width, height);

        // Draw elements in z-order
        for (const el of elements) {
          ctx.save();
          if (el.opacity) ctx.globalAlpha = el.opacity;

          if (el.type === 'rect') {
            ctx.fillStyle = el.fill || '#F16A21';
            ctx.fillRect(el.left || 0, el.top || 0, el.width || 200, el.height || 100);
          } else if (el.type === 'circle') {
            ctx.fillStyle = el.fill || '#FFCE38';
            ctx.beginPath();
            ctx.arc(el.left + el.radius, el.top + el.radius, el.radius || 50, 0, Math.PI * 2);
            ctx.fill();
          } else if (el.type === 'text') {
            ctx.fillStyle = el.fill || '#1E293B';
            ctx.font = `${el.fontWeight || '400'} ${el.fontSize || 32}px ${el.fontFamily || 'sans-serif'}`;
            ctx.fillText(el.text || '', el.left || 50, el.top || 100);
          }
          ctx.restore();
        }
      }

      // Convert offscreen canvas to binary Blob
      const blob = await new Promise<Blob | null>((resolve) =>
        offscreen.toBlob((b) => resolve(b), 'image/png', 1.0)
      );

      if (!blob) throw new Error('Could not render canvas to image.');

      // Upload rendered image directly to Cloudflare R2
      const filename = `${project?.title?.replace(/\s+/g, '-').toLowerCase() || 'design'}-${Date.now()}.png`;
      const formData = new FormData();
      formData.append('file', new File([blob], filename, { type: 'image/png' }));

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!uploadRes.ok) {
        throw new Error('Upload to R2 storage failed.');
      }

      const uploadData = await uploadRes.json();
      const media = uploadData.media;

      // Update project record with latest exportedMediaAssetId
      await fetch(`/api/studio/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exportedMediaAssetId: media.id,
          thumbnailUrl: media.url,
        }),
      });

      // Synchronize into Create Post composer draft state
      const composerDraft = {
        mediaFile: {
          id: media.id,
          url: media.url,
          thumbnailUrl: media.thumbnailUrl,
          name: media.originalName,
          size: media.size,
          mimeType: media.mimeType,
        },
        masterCaption: `Check out our latest update! Designed in PostNexa Studio. ✨`,
        syncCaptions: true,
      };

      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem('smos:create-post-composer', JSON.stringify(composerDraft));
      }

      // Seamless redirect to composer
      router.push(`/create-post?fromStudio=true&mediaId=${media.id}&designId=${projectId}`);
    } catch (err: any) {
      console.error('Export error:', err);
      alert(err?.message || 'Failed to export design to composer.');
      setIsExporting(false);
    }
  };

  // Client-Side Direct Download (PNG)
  const handleDownload = () => {
    const width = project?.width || 1080;
    const height = project?.height || 1080;
    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const ctx = offscreen.getContext('2d');

    if (ctx) {
      ctx.fillStyle = canvasBg;
      ctx.fillRect(0, 0, width, height);

      for (const el of elements) {
        ctx.save();
        if (el.opacity) ctx.globalAlpha = el.opacity;
        if (el.type === 'rect') {
          ctx.fillStyle = el.fill || '#F16A21';
          ctx.fillRect(el.left || 0, el.top || 0, el.width || 200, el.height || 100);
        } else if (el.type === 'circle') {
          ctx.fillStyle = el.fill || '#FFCE38';
          ctx.beginPath();
          ctx.arc(el.left + el.radius, el.top + el.radius, el.radius || 50, 0, Math.PI * 2);
          ctx.fill();
        } else if (el.type === 'text') {
          ctx.fillStyle = el.fill || '#1E293B';
          ctx.font = `${el.fontWeight || '400'} ${el.fontSize || 32}px ${el.fontFamily || 'sans-serif'}`;
          ctx.fillText(el.text || '', el.left || 50, el.top || 100);
        }
        ctx.restore();
      }
    }

    const a = document.createElement('a');
    a.download = `${project?.title || 'design'}.png`;
    a.href = offscreen.toDataURL('image/png');
    a.click();
  };

  if (isLoading || !project) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center space-y-3 text-white">
        <div className="w-8 h-8 border-3 border-orange-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-400">Loading your canvas project...</p>
      </div>
    );
  }

  // Calculate scaled artboard viewport
  const baseWidth = project.width;
  const baseHeight = project.height;
  const displayScale = (zoomLevel / 100) * 0.45; // scale factor to fit comfortably on 1080p

  return (
    <div className="min-h-screen flex flex-col bg-slate-900 text-slate-100 select-none overflow-hidden">
      {/* 1. TOP STUDIO TOOLBAR */}
      <header className="h-14 border-b border-slate-800 bg-slate-950 px-4 flex items-center justify-between shrink-0 z-30">
        <div className="flex items-center gap-3">
          <Link
            href="/studio"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
            title="Back to Studio Hub"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>

          {/* Editable Project Title */}
          <input
            type="text"
            value={project.title}
            onChange={(e) => handleUpdateTitle(e.target.value)}
            className="text-xs sm:text-sm font-bold bg-transparent text-white border-b border-transparent hover:border-slate-700 focus:border-orange-500 focus:outline-none px-1 py-0.5 max-w-[220px] truncate"
            title="Click to rename design"
          />

          <span className="text-[11px] font-semibold text-slate-400 bg-slate-800/80 px-2 py-0.5 rounded-md border border-slate-700">
            {project.width} × {project.height}
          </span>

          {/* Autosave status indicator */}
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-400">
            {saveStatus === 'saving' ? (
              <span className="text-amber-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" /> Saving...
              </span>
            ) : (
              <span className="text-emerald-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Saved
              </span>
            )}
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          {brandKit && (
            <button
              onClick={handleApplyBrandKit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-orange-500/40 bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 text-xs font-bold transition-colors"
              title="Apply your brand colors and fonts"
            >
              <Tag className="w-3.5 h-3.5" />
              Apply Brand
            </button>
          )}

          <button
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </button>

          <button
            onClick={handleExportToComposer}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold shadow-xs hover:shadow-sm transition-all"
          >
            <Send className="w-3.5 h-3.5" />
            {isExporting ? 'Exporting to R2...' : 'Use in Post'}
          </button>
        </div>
      </header>

      {/* 2. MAIN STUDIO WORKSPACE */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Vertical Icon Bar */}
        <div className="w-16 border-r border-slate-800 bg-slate-950 flex flex-col items-center py-3 gap-2 shrink-0 z-20">
          <button
            onClick={() => setActiveLeftTab('templates')}
            className={`p-2.5 rounded-xl flex flex-col items-center gap-1 text-[10px] font-bold transition-all w-14 ${
              activeLeftTab === 'templates' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Layout className="w-4 h-4" />
            Templates
          </button>

          <button
            onClick={() => setActiveLeftTab('elements')}
            className={`p-2.5 rounded-xl flex flex-col items-center gap-1 text-[10px] font-bold transition-all w-14 ${
              activeLeftTab === 'elements' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Square className="w-4 h-4" />
            Elements
          </button>

          <button
            onClick={() => setActiveLeftTab('text')}
            className={`p-2.5 rounded-xl flex flex-col items-center gap-1 text-[10px] font-bold transition-all w-14 ${
              activeLeftTab === 'text' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Type className="w-4 h-4" />
            Text
          </button>

          <button
            onClick={() => setActiveLeftTab('uploads')}
            className={`p-2.5 rounded-xl flex flex-col items-center gap-1 text-[10px] font-bold transition-all w-14 ${
              activeLeftTab === 'uploads' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <FileImage className="w-4 h-4" />
            Media
          </button>

          <button
            onClick={() => setActiveLeftTab('brand')}
            className={`p-2.5 rounded-xl flex flex-col items-center gap-1 text-[10px] font-bold transition-all w-14 ${
              activeLeftTab === 'brand' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Tag className="w-4 h-4" />
            Brand Kit
          </button>

          <button
            onClick={() => setActiveLeftTab('ai')}
            className={`p-2.5 rounded-xl flex flex-col items-center gap-1 text-[10px] font-bold transition-all w-14 ${
              activeLeftTab === 'ai' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            AI Copilot
          </button>
        </div>

        {/* Left Secondary Drawer Panel */}
        <div className="w-72 border-r border-slate-800 bg-slate-900/90 backdrop-blur-xs flex flex-col shrink-0 overflow-y-auto p-4 space-y-4 z-10 scrollbar-none">
          {activeLeftTab === 'templates' && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">Social Templates</h3>
              <p className="text-[11px] text-slate-400">Click any blueprint to load it into your canvas.</p>
              <div className="space-y-2.5 pt-1">
                {SYSTEM_STUDIO_TEMPLATES.map((tmpl) => (
                  <div
                    key={tmpl.id}
                    onClick={() => handleApplyTemplate(tmpl)}
                    className="p-3 rounded-xl bg-slate-800/80 border border-slate-700 hover:border-orange-500 hover:bg-slate-800 cursor-pointer transition-all space-y-1.5 group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white group-hover:text-orange-400 transition-colors">
                        {tmpl.title}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400">{tmpl.niche}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-1">{tmpl.description}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeLeftTab === 'elements' && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">Elements & Shapes</h3>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  onClick={() => handleAddShape('rect')}
                  className="p-3 rounded-xl bg-slate-800 border border-slate-700 hover:border-orange-500 flex flex-col items-center justify-center gap-1.5 transition-all text-xs font-semibold"
                >
                  <Square className="w-5 h-5 text-orange-400" />
                  Rectangle
                </button>
                <button
                  onClick={() => handleAddShape('circle')}
                  className="p-3 rounded-xl bg-slate-800 border border-slate-700 hover:border-orange-500 flex flex-col items-center justify-center gap-1.5 transition-all text-xs font-semibold"
                >
                  <Circle className="w-5 h-5 text-amber-400" />
                  Circle
                </button>
                <button
                  onClick={() => handleAddShape('badge')}
                  className="col-span-2 p-3 rounded-xl bg-slate-800 border border-slate-700 hover:border-orange-500 flex items-center justify-center gap-2 transition-all text-xs font-semibold"
                >
                  <Sparkles className="w-4 h-4 text-orange-400" />
                  CTA Pill Badge
                </button>
              </div>

              <div className="pt-2">
                <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Canvas Background</label>
                <div className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-700 bg-slate-800">
                  <input
                    type="color"
                    value={canvasBg}
                    onChange={(e) => {
                      setCanvasBg(e.target.value);
                      triggerAutosave(elements, e.target.value);
                    }}
                    className="w-7 h-7 rounded-lg border-0 cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    value={canvasBg}
                    onChange={(e) => {
                      setCanvasBg(e.target.value);
                      triggerAutosave(elements, e.target.value);
                    }}
                    className="w-full bg-transparent text-xs font-mono uppercase focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {activeLeftTab === 'text' && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">Add Typography</h3>
              <div className="space-y-2 pt-1">
                <button
                  onClick={() => handleAddText('heading')}
                  className="w-full text-left p-3 rounded-xl bg-slate-800 border border-slate-700 hover:border-orange-500 transition-all"
                >
                  <p className="text-base font-extrabold text-white">Add a Headline</p>
                  <p className="text-[11px] text-slate-400">Bold 56px H1 text for viral hooks</p>
                </button>

                <button
                  onClick={() => handleAddText('subheading')}
                  className="w-full text-left p-3 rounded-xl bg-slate-800 border border-slate-700 hover:border-orange-500 transition-all"
                >
                  <p className="text-sm font-bold text-white">Add a Subheading</p>
                  <p className="text-[11px] text-slate-400">Medium 32px H2 text for value</p>
                </button>

                <button
                  onClick={() => handleAddText('body')}
                  className="w-full text-left p-3 rounded-xl bg-slate-800 border border-slate-700 hover:border-orange-500 transition-all"
                >
                  <p className="text-xs font-medium text-white">Add Body Paragraph</p>
                  <p className="text-[11px] text-slate-400">Regular 22px text for details</p>
                </button>
              </div>
            </div>
          )}

          {activeLeftTab === 'uploads' && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">Workspace Media</h3>
              <p className="text-[11px] text-slate-400">Click any image to insert it directly onto your artboard.</p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                {workspaceMedia.map((m) => (
                  <div
                    key={m.id}
                    onClick={() => handleAddImage(m.displayUrl || m.thumbnailUrl || m.url)}
                    className="aspect-square rounded-xl bg-slate-800 border border-slate-700 hover:border-orange-500 cursor-pointer overflow-hidden relative group"
                  >
                    <img src={m.displayUrl || m.thumbnailUrl || m.url} alt={m.originalName} className="w-full h-full object-cover" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeLeftTab === 'brand' && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">Brand Kit Palette</h3>
              {brandKit ? (
                <div className="space-y-3 pt-1">
                  <div className="p-3 rounded-xl bg-slate-800 border border-slate-700 space-y-2">
                    <p className="text-xs font-bold text-white">{brandKit.name}</p>
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-md" style={{ backgroundColor: brandKit.primaryColor }} title="Primary" />
                      <span className="w-6 h-6 rounded-md" style={{ backgroundColor: brandKit.secondaryColor }} title="Secondary" />
                      <span className="w-6 h-6 rounded-md" style={{ backgroundColor: brandKit.accentColor }} title="Accent" />
                      <span className="w-6 h-6 rounded-md border border-slate-600" style={{ backgroundColor: brandKit.backgroundColor }} title="Canvas BG" />
                    </div>
                  </div>

                  <button
                    onClick={handleApplyBrandKit}
                    className="w-full py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold transition-all shadow-xs"
                  >
                    Apply Brand Theme
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-400">Loading brand kit...</p>
              )}
            </div>
          )}

          {activeLeftTab === 'ai' && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-300" /> AI Design Copilot
              </h3>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Enter your topic and let Gemini generate a high-performing headline, subtext, and color palette.
              </p>
              <div className="space-y-2 pt-1">
                <textarea
                  rows={3}
                  placeholder="e.g. Flash 40% off sale on leather bags this weekend only..."
                  className="w-full p-2.5 text-xs rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
                />
                <button
                  onClick={() => handleAddText('heading')}
                  className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold transition-all"
                >
                  Generate Layout Idea
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 3. CENTER RESPONSIVE ARTBOARD STAGE */}
        <div className="flex-1 bg-slate-900 flex flex-col items-center justify-center p-6 relative overflow-auto">
          {/* Zoom & Fit Toolbar Overlay */}
          <div className="absolute bottom-4 left-6 z-10 flex items-center gap-1 bg-slate-950/80 backdrop-blur-md border border-slate-800 rounded-xl p-1 shadow-lg text-xs font-semibold text-slate-300">
            <button
              onClick={() => setZoomLevel((z) => Math.max(25, z - 10))}
              className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="w-12 text-center text-[11px]">{zoomLevel}%</span>
            <button
              onClick={() => setZoomLevel((z) => Math.min(200, z + 10))}
              className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              onClick={() => setZoomLevel(100)}
              className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Interactive Scaled Canvas Container */}
          <div
            ref={artboardRef}
            style={{
              width: `${baseWidth * displayScale}px`,
              height: `${baseHeight * displayScale}px`,
              backgroundColor: canvasBg,
            }}
            className="rounded-xl shadow-2xl relative transition-all duration-150 overflow-hidden border border-slate-700/60"
          >
            {elements.map((el) => {
              const scaledLeft = (el.left || 0) * displayScale;
              const scaledTop = (el.top || 0) * displayScale;
              const scaledWidth = el.width ? el.width * displayScale : undefined;
              const scaledHeight = el.height ? el.height * displayScale : undefined;
              const scaledFontSize = el.fontSize ? el.fontSize * displayScale : undefined;

              if (el.type === 'rect') {
                return (
                  <div
                    key={el.id}
                    style={{
                      position: 'absolute',
                      left: `${scaledLeft}px`,
                      top: `${scaledTop}px`,
                      width: `${scaledWidth}px`,
                      height: `${scaledHeight}px`,
                      backgroundColor: el.fill || '#F16A21',
                      borderRadius: el.rx ? `${el.rx * displayScale}px` : '8px',
                      opacity: el.opacity ?? 1,
                    }}
                    onClick={() => setSelectedElementId(el.id)}
                    className={`cursor-pointer transition-all ${
                      selectedElementId === el.id ? 'ring-2 ring-orange-500' : ''
                    }`}
                  />
                );
              }

              if (el.type === 'circle') {
                const scaledRadius = (el.radius || 50) * displayScale;
                return (
                  <div
                    key={el.id}
                    style={{
                      position: 'absolute',
                      left: `${scaledLeft}px`,
                      top: `${scaledTop}px`,
                      width: `${scaledRadius * 2}px`,
                      height: `${scaledRadius * 2}px`,
                      backgroundColor: el.fill || '#FFCE38',
                      borderRadius: '50%',
                      opacity: el.opacity ?? 1,
                    }}
                    onClick={() => setSelectedElementId(el.id)}
                    className={`cursor-pointer transition-all ${
                      selectedElementId === el.id ? 'ring-2 ring-orange-500' : ''
                    }`}
                  />
                );
              }

              if (el.type === 'text') {
                return (
                  <div
                    key={el.id}
                    style={{
                      position: 'absolute',
                      left: `${scaledLeft}px`,
                      top: `${scaledTop}px`,
                      width: scaledWidth ? `${scaledWidth}px` : 'auto',
                      fontSize: `${scaledFontSize}px`,
                      fontWeight: el.fontWeight || '600',
                      fontFamily: el.fontFamily || 'Inter',
                      color: el.fill || '#1E293B',
                      textAlign: el.textAlign || 'left',
                      lineHeight: 1.2,
                    }}
                    onClick={() => setSelectedElementId(el.id)}
                    className={`cursor-pointer transition-all leading-tight ${
                      selectedElementId === el.id ? 'ring-2 ring-orange-500 rounded p-1' : ''
                    }`}
                  >
                    {el.text}
                  </div>
                );
              }

              if (el.type === 'image') {
                return (
                  <img
                    key={el.id}
                    src={el.src}
                    alt="asset"
                    style={{
                      position: 'absolute',
                      left: `${scaledLeft}px`,
                      top: `${scaledTop}px`,
                      width: `${scaledWidth}px`,
                      height: `${scaledHeight}px`,
                      objectFit: 'cover',
                      borderRadius: '8px',
                    }}
                    onClick={() => setSelectedElementId(el.id)}
                    className={`cursor-pointer ${selectedElementId === el.id ? 'ring-2 ring-orange-500' : ''}`}
                  />
                );
              }

              return null;
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
