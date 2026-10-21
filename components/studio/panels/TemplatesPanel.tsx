'use client';

import React, { useState } from 'react';
import { Search, Layout, Filter, Sparkles } from 'lucide-react';
import { SYSTEM_STUDIO_TEMPLATES, StudioTemplateDefinition } from '@/lib/studio/templates-data';

interface TemplatesPanelProps {
  onApplyTemplate: (template: StudioTemplateDefinition) => void;
}

export default function TemplatesPanel({ onApplyTemplate }: TemplatesPanelProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const categories = [
    { id: 'ALL', label: 'All Templates' },
    { id: 'INSTAGRAM_POST', label: 'Instagram (1:1)' },
    { id: 'INSTAGRAM_STORY', label: 'Stories (9:16)' },
    { id: 'FACEBOOK_POST', label: 'Facebook (1.91:1)' },
    { id: 'TIKTOK_COVER', label: 'TikTok Covers' },
    { id: 'YOUTUBE_THUMBNAIL', label: 'YouTube (16:9)' },
    { id: 'LINKEDIN_POST', label: 'LinkedIn Posts' },
    { id: 'PINTEREST_PIN', label: 'Pinterest Pins' },
  ];

  const filteredTemplates = SYSTEM_STUDIO_TEMPLATES.filter((tmpl) => {
    const matchesCategory = selectedCategory === 'ALL' || tmpl.category === selectedCategory;
    const matchesSearch =
      tmpl.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      tmpl.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      tmpl.tags.some((tag) => tag.toLowerCase().includes(searchTerm.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="p-4 space-y-4 select-none">
      <div>
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Templates Library</h3>
        <p className="text-xs text-slate-400">
          Choose from 40+ professional, editable blueprints across all social formats.
        </p>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          placeholder="Search 44 templates..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-orange-500/60"
        />
      </div>

      {/* Category Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {categories.map((c) => (
          <button
            key={c.id}
            onClick={() => setSelectedCategory(c.id)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition-all ${
              selectedCategory === c.id
                ? 'bg-orange-600 text-white shadow-sm shadow-orange-950/40'
                : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Templates List */}
      <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
        {filteredTemplates.map((template) => (
          <button
            key={template.id}
            onClick={() => onApplyTemplate(template)}
            className="w-full text-left p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-orange-500/60 hover:bg-slate-800 transition-all group"
          >
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono font-bold">
                {template.width}×{template.height}
              </span>
              <span className="text-[10px] text-orange-400 group-hover:translate-x-0.5 transition-transform font-bold">
                APPLY ➔
              </span>
            </div>
            <h4 className="text-xs font-bold text-slate-200 group-hover:text-white mb-1">{template.title}</h4>
            <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">{template.description}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
