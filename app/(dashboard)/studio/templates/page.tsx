'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import {
  Layout,
  Search,
  Filter,
  ArrowLeft,
  Sparkles,
  Palette,
  Sliders,
  Check,
  ChevronRight,
} from 'lucide-react';
import { StudioTemplateDefinition } from '@/lib/studio/templates-data';

const CATEGORIES = [
  { id: 'ALL', name: 'All Formats' },
  { id: 'INSTAGRAM_POST', name: 'Instagram Posts (1:1)' },
  { id: 'INSTAGRAM_STORY', name: 'Stories & TikTok (9:16)' },
  { id: 'YOUTUBE_THUMBNAIL', name: 'YouTube Covers (16:9)' },
  { id: 'LINKEDIN_POST', name: 'LinkedIn / Facebook (1.91:1)' },
  { id: 'PINTEREST_PIN', name: 'Pinterest Pins (2:3)' },
];

const NICHES = [
  { id: 'ALL', name: 'All Niches' },
  { id: 'TECH', name: 'Tech & SaaS' },
  { id: 'E_COMMERCE', name: 'E-commerce & Retail' },
  { id: 'AGENCY', name: 'Agencies & Creators' },
  { id: 'GENERAL', name: 'General & Quotes' },
];

export default function StudioTemplatesPage() {
  const router = useRouter();
  const [templates, setTemplates] = useState<StudioTemplateDefinition[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedNiche, setSelectedNiche] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isCustomizing, setIsCustomizing] = useState(false);

  useEffect(() => {
    fetchTemplates();
  }, [selectedCategory, selectedNiche]);

  const fetchTemplates = async () => {
    setIsLoading(true);
    try {
      let url = '/api/studio/templates?';
      if (selectedCategory !== 'ALL') url += `category=${selectedCategory}&`;
      if (selectedNiche !== 'ALL') url += `niche=${selectedNiche}&`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setTemplates(data.templates || []);
      }
    } catch (err) {
      console.error('Failed to fetch templates:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCustomize = async (template: StudioTemplateDefinition) => {
    setIsCustomizing(true);
    try {
      const res = await fetch('/api/studio/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: template.title,
          category: template.category,
          width: template.width,
          height: template.height,
          canvasData: JSON.stringify(template.canvasData),
          templateId: template.id,
          thumbnailUrl: template.thumbnailUrl,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        router.push(`/studio/editor/${data.project.id}`);
      }
    } catch (err) {
      console.error('Failed to open template in editor:', err);
      setIsCustomizing(false);
    }
  };

  const filteredTemplates = templates.filter(
    (t) =>
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.tags.some((tag) => tag.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Navigation Bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/studio"
              className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <Layout className="w-6 h-6 text-blue-600" />
                Social Media Templates
              </h1>
              <p className="text-xs text-slate-500">
                Pick a professionally crafted template and customize it in the PostNexa Studio.
              </p>
            </div>
          </div>

          <Link
            href="/studio"
            className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl shadow-2xs transition-colors"
          >
            My Designs
          </Link>
        </div>

        {/* Filter Toolbar */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Search */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search templates by topic, niche, or keywords (e.g. sale, quote, tech)..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>

            {/* Niche Dropdown */}
            <div className="flex items-center gap-2 shrink-0">
              <Filter className="w-4 h-4 text-slate-400" />
              <select
                value={selectedNiche}
                onChange={(e) => setSelectedNiche(e.target.value)}
                className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              >
                {NICHES.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Category Pill Filters */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition-all ${
                  selectedCategory === cat.id
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>

        {/* Templates Grid */}
        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 py-8">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-72 rounded-2xl bg-slate-100 animate-pulse border border-slate-200" />
            ))}
          </div>
        ) : filteredTemplates.length === 0 ? (
          <div className="p-12 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/50 space-y-3">
            <Layout className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="text-sm font-bold text-slate-800">No templates found</h3>
            <p className="text-xs text-slate-500">Try adjusting your category or keyword filters.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredTemplates.map((template) => (
              <div
                key={template.id}
                className="group rounded-2xl border border-slate-200/90 bg-white hover:border-blue-300 hover:shadow-lg transition-all overflow-hidden flex flex-col justify-between"
              >
                {/* Visual Blueprint Mockup Container */}
                <div className="relative aspect-4/3 bg-slate-50 p-6 flex items-center justify-center border-b border-slate-100 overflow-hidden">
                  <div className="w-full h-full rounded-xl bg-white border border-slate-200/80 shadow-xs p-4 flex flex-col justify-between group-hover:scale-[1.02] transition-transform duration-300">
                    <div className="space-y-1.5">
                      <div className="h-2.5 w-16 bg-blue-100 rounded-full" />
                      <div className="h-4 w-3/4 bg-slate-800 rounded-md" />
                      <div className="h-2.5 w-full bg-slate-200 rounded-full mt-2" />
                      <div className="h-2.5 w-4/5 bg-slate-200 rounded-full" />
                    </div>
                    <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                      <div className="h-6 w-20 bg-orange-500 rounded-lg" />
                      <div className="h-3 w-16 bg-slate-200 rounded-full" />
                    </div>
                  </div>

                  {/* Hover action overlay */}
                  <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center p-4">
                    <button
                      onClick={() => handleCustomize(template)}
                      disabled={isCustomizing}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md transition-all flex items-center gap-1.5"
                    >
                      <Sparkles className="w-4 h-4 text-amber-300" />
                      Customize in Studio
                    </button>
                  </div>

                  <span className="absolute top-3 left-3 px-2 py-0.5 rounded-md text-[10px] font-bold bg-white/90 text-slate-700 shadow-2xs">
                    {template.width} × {template.height}
                  </span>
                </div>

                {/* Template Info Footer */}
                <div className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
                      {template.title}
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 shrink-0">
                      {template.niche}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                    {template.description}
                  </p>

                  <div className="pt-2 flex items-center justify-between border-t border-slate-100">
                    <span className="text-[11px] font-semibold text-slate-400">
                      {template.category.replace('_', ' ')}
                    </span>
                    <button
                      onClick={() => handleCustomize(template)}
                      disabled={isCustomizing}
                      className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                    >
                      Use Template <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
