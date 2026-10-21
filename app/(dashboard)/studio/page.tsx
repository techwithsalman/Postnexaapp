'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import {
  Palette,
  Plus,
  Layout,
  Tag,
  Search,
  Filter,
  MoreVertical,
  ExternalLink,
  Trash2,
  Copy,
  Clock,
  Sparkles,
  ArrowRight,
  Sliders,
  CheckCircle2,
  FileImage,
} from 'lucide-react';

interface DesignProjectSummary {
  id: string;
  title: string;
  category: string;
  width: number;
  height: number;
  thumbnailUrl: string | null;
  exportedMediaAssetId: string | null;
  version: number;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

const PRESET_FORMATS = [
  {
    id: 'INSTAGRAM_POST',
    name: 'Instagram Square',
    dimensions: '1080 × 1080',
    aspect: '1:1',
    width: 1080,
    height: 1080,
    icon: '📸',
    color: 'from-pink-500/10 to-orange-500/10 border-pink-200',
  },
  {
    id: 'INSTAGRAM_STORY',
    name: 'Story / Reel / TikTok',
    dimensions: '1080 × 1920',
    aspect: '9:16',
    width: 1080,
    height: 1920,
    icon: '📱',
    color: 'from-purple-500/10 to-pink-500/10 border-purple-200',
  },
  {
    id: 'YOUTUBE_THUMBNAIL',
    name: 'YouTube Thumbnail',
    dimensions: '1280 × 720',
    aspect: '16:9',
    width: 1280,
    height: 720,
    icon: '🎬',
    color: 'from-red-500/10 to-orange-500/10 border-red-200',
  },
  {
    id: 'FACEBOOK_POST',
    name: 'Facebook / LinkedIn',
    dimensions: '1200 × 630',
    aspect: '1.91:1',
    width: 1200,
    height: 630,
    icon: '💼',
    color: 'from-blue-500/10 to-indigo-500/10 border-blue-200',
  },
  {
    id: 'PINTEREST_PIN',
    name: 'Pinterest Pin',
    dimensions: '1000 × 1500',
    aspect: '2:3',
    width: 1000,
    height: 1500,
    icon: '📌',
    color: 'from-rose-500/10 to-red-500/10 border-rose-200',
  },
];

export default function StudioDashboardPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<DesignProjectSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [isCreating, setIsCreating] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customWidth, setCustomWidth] = useState(1080);
  const [customHeight, setCustomHeight] = useState(1080);
  const [customTitle, setCustomTitle] = useState('Custom Graphic');

  useEffect(() => {
    fetchProjects();
  }, [selectedCategory]);

  const fetchProjects = async () => {
    setIsLoading(true);
    try {
      let url = '/api/studio/projects?limit=50';
      if (selectedCategory !== 'ALL') {
        url += `&category=${selectedCategory}`;
      }
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setProjects(data.projects || []);
      }
    } catch (err) {
      console.error('Failed to load projects:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreatePreset = async (preset: typeof PRESET_FORMATS[0]) => {
    setIsCreating(true);
    try {
      const res = await fetch('/api/studio/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `New ${preset.name}`,
          category: preset.id,
          width: preset.width,
          height: preset.height,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        router.push(`/studio/editor/${data.project.id}`);
      }
    } catch (err) {
      console.error('Error creating design:', err);
      setIsCreating(false);
    }
  };

  const handleCreateCustom = async () => {
    setIsCreating(true);
    try {
      const res = await fetch('/api/studio/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: customTitle.trim() || 'Custom Graphic',
          category: 'CUSTOM',
          width: Number(customWidth) || 1080,
          height: Number(customHeight) || 1080,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        router.push(`/studio/editor/${data.project.id}`);
      }
    } catch (err) {
      console.error('Error creating custom design:', err);
      setIsCreating(false);
    }
  };

  const handleDeleteProject = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to delete this design?')) return;
    try {
      const res = await fetch(`/api/studio/projects/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setProjects((prev) => prev.filter((p) => p.id !== id));
      }
    } catch (err) {
      console.error('Error deleting design:', err);
    }
  };

  const handleDuplicateProject = async (p: DesignProjectSummary, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/studio/projects/${p.id}`);
      if (!res.ok) return;
      const data = await res.json();

      const dupRes = await fetch('/api/studio/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `${p.title} (Copy)`,
          category: p.category,
          width: p.width,
          height: p.height,
          canvasData: data.project.canvasData,
          thumbnailUrl: p.thumbnailUrl,
        }),
      });

      if (dupRes.ok) {
        const dupData = await dupRes.json();
        setProjects((prev) => [dupData.project, ...prev]);
      }
    } catch (err) {
      console.error('Error duplicating design:', err);
    }
  };

  const filteredProjects = projects.filter((p) =>
    p.title.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Header Banner */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 sm:p-8 rounded-2xl bg-gradient-to-r from-orange-500/10 via-amber-500/5 to-transparent border border-orange-200/80 bg-white shadow-xs">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-orange-100 text-orange-700 border border-orange-200">
                Phase 2
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
                <Palette className="w-7 h-7 text-[#F16A21]" />
                AI Content Studio
              </h1>
            </div>
            <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
              Design viral social graphics with Canva-style drag & drop, 1-click brand kits, pre-made templates, and instant direct publishing to Instagram, Facebook, TikTok, and more.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/studio/brand-kit"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold shadow-2xs transition-colors"
            >
              <Tag className="w-4 h-4 text-orange-600" />
              Brand Kit
            </Link>
            <Link
              href="/studio/templates"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold shadow-2xs transition-colors"
            >
              <Layout className="w-4 h-4 text-blue-600" />
              Templates
            </Link>
            <button
              onClick={() => setCustomModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold shadow-xs hover:shadow-sm transition-all"
            >
              <Plus className="w-4 h-4" />
              Custom Size
            </button>
          </div>
        </div>

        {/* Quick Start Presets */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              Start with a Format
            </h2>
            <Link
              href="/studio/templates"
              className="text-xs font-semibold text-orange-600 hover:text-orange-700 flex items-center gap-1"
            >
              Browse all 40+ templates <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            {PRESET_FORMATS.map((preset) => (
              <button
                key={preset.id}
                disabled={isCreating}
                onClick={() => handleCreatePreset(preset)}
                className={`group text-left p-4 rounded-xl border bg-gradient-to-br ${preset.color} bg-white hover:border-orange-400 hover:shadow-md transition-all flex flex-col justify-between h-36`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl group-hover:scale-110 transition-transform">{preset.icon}</span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-white/80 text-slate-700 border border-slate-200/60 shadow-2xs">
                    {preset.aspect}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900 group-hover:text-orange-600 transition-colors">
                    {preset.name}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{preset.dimensions} px</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* My Designs Section */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200/80">
            <div>
              <h2 className="text-lg font-bold text-slate-900">My Saved Designs</h2>
              <p className="text-xs text-slate-500">Reopen, duplicate, or export any of your saved design projects.</p>
            </div>

            {/* Search & Filter */}
            <div className="flex items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search designs..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 transition-all"
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 transition-all"
              >
                <option value="ALL">All Categories</option>
                <option value="INSTAGRAM_POST">Instagram Posts</option>
                <option value="INSTAGRAM_STORY">Stories / Reels</option>
                <option value="YOUTUBE_THUMBNAIL">YouTube Covers</option>
                <option value="FACEBOOK_POST">Facebook / LinkedIn</option>
                <option value="PINTEREST_PIN">Pinterest Pins</option>
                <option value="CUSTOM">Custom Sizes</option>
              </select>
            </div>
          </div>

          {/* Projects Grid */}
          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 py-8">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-56 rounded-2xl bg-slate-100 animate-pulse border border-slate-200" />
              ))}
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="p-12 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/50 space-y-3">
              <div className="w-12 h-12 rounded-full bg-orange-100 text-[#F16A21] flex items-center justify-center mx-auto">
                <Palette className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">No designs found</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {searchQuery
                  ? 'No saved projects match your search query.'
                  : 'Start by choosing one of the formats above or open a pre-made template.'}
              </p>
              <button
                onClick={() => handleCreatePreset(PRESET_FORMATS[0])}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold transition-all shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Create First Design
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {filteredProjects.map((project) => (
                <div
                  key={project.id}
                  onClick={() => router.push(`/studio/editor/${project.id}`)}
                  className="group relative rounded-2xl border border-slate-200/90 bg-white hover:border-orange-300 hover:shadow-md transition-all cursor-pointer overflow-hidden flex flex-col justify-between"
                >
                  {/* Canvas Preview Area */}
                  <div className="relative aspect-square bg-slate-50 flex items-center justify-center border-b border-slate-100 overflow-hidden">
                    {project.thumbnailUrl ? (
                      <img
                        src={project.thumbnailUrl}
                        alt={project.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-50 to-orange-50/30 text-slate-400 group-hover:text-orange-500 transition-colors">
                        <Palette className="w-10 h-10 opacity-40 mb-1" />
                        <span className="text-[10px] font-semibold text-slate-400">
                          {project.width} × {project.height}
                        </span>
                      </div>
                    )}

                    {/* Quick action hover overlay */}
                    <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 p-3">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          router.push(`/studio/editor/${project.id}`);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-bold shadow-md hover:bg-orange-50 transition-colors"
                      >
                        Open Editor
                      </button>
                    </div>

                    {/* Category pill */}
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[10px] font-bold bg-white/90 text-slate-700 shadow-2xs backdrop-blur-xs">
                      {project.category.replace('_', ' ')}
                    </span>
                  </div>

                  {/* Info Footer */}
                  <div className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-bold text-slate-900 truncate group-hover:text-orange-600 transition-colors">
                        {project.title}
                      </h3>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          title="Duplicate Design"
                          onClick={(e) => handleDuplicateProject(project, e)}
                          className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          title="Delete Design"
                          onClick={(e) => handleDeleteProject(project.id, e)}
                          className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>{project.width} × {project.height} px</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {new Date(project.updatedAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Custom Size Modal */}
      {customModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-6 space-y-5 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Sliders className="w-5 h-5 text-orange-600" />
                Custom Artboard Dimensions
              </h3>
              <button
                onClick={() => setCustomModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Project Name</label>
                <input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="e.g. Website Hero Banner"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Width (px)</label>
                  <input
                    type="number"
                    min={100}
                    max={4000}
                    value={customWidth}
                    onChange={(e) => setCustomWidth(parseInt(e.target.value, 10) || 1080)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Height (px)</label>
                  <input
                    type="number"
                    min={100}
                    max={4000}
                    value={customHeight}
                    onChange={(e) => setCustomHeight(parseInt(e.target.value, 10) || 1080)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                Supports sizes from 100 × 100 up to 4000 × 4000 pixels.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                onClick={() => setCustomModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateCustom}
                disabled={isCreating}
                className="px-4 py-2 text-xs font-bold text-white bg-[#F16A21] hover:bg-[#D95610] rounded-xl shadow-xs transition-all"
              >
                Create Artboard
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
