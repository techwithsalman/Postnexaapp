'use client';

import React from 'react';
import { Type, Heading1, Heading2, AlignLeft, Sparkles } from 'lucide-react';

interface TextPanelProps {
  onAddText: (preset: 'heading' | 'subheading' | 'body' | 'eyebrow') => void;
  brandHeadingFont?: string;
  brandBodyFont?: string;
}

export default function TextPanel({ onAddText, brandHeadingFont = 'Inter', brandBodyFont = 'Inter' }: TextPanelProps) {
  const presets = [
    {
      id: 'heading',
      label: 'Add a Heading',
      preview: 'Viral Headline',
      style: 'text-2xl font-extrabold text-white',
      desc: 'Bold hook to capture attention (64px)',
      icon: Heading1,
    },
    {
      id: 'subheading',
      label: 'Add a Subheading',
      preview: 'Key Value Proposition & Supporting Hook',
      style: 'text-base font-semibold text-slate-300',
      desc: 'Secondary benefit statement (36px)',
      icon: Heading2,
    },
    {
      id: 'body',
      label: 'Add Body Text',
      preview: 'Paragraph description explaining your offer or bullet points.',
      style: 'text-xs text-slate-400',
      desc: 'Readable supporting copy (24px)',
      icon: AlignLeft,
    },
    {
      id: 'eyebrow',
      label: 'Add Eyebrow Tag',
      preview: 'LIMITED TIME LAUNCH',
      style: 'text-[11px] font-black uppercase tracking-widest text-orange-400',
      desc: 'Category or announcement pill',
      icon: Sparkles,
    },
  ];

  return (
    <div className="p-4 space-y-6 select-none">
      <div>
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Typography Blocks</h3>
        <p className="text-xs text-slate-400">Click to add editable text layers to your canvas.</p>
      </div>

      <div className="space-y-3">
        {presets.map((p) => (
          <button
            key={p.id}
            onClick={() => onAddText(p.id as any)}
            className="w-full text-left p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/60 hover:border-orange-500/60 hover:bg-slate-800 transition-all group"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">{p.label}</span>
              <span className="text-[10px] text-orange-400 group-hover:translate-x-0.5 transition-transform font-bold">+ ADD</span>
            </div>
            <div className={`${p.style} py-1 truncate`}>{p.preview}</div>
            <div className="text-[10px] text-slate-400 mt-0.5">{p.desc}</div>
          </button>
        ))}
      </div>

      <div className="pt-2 border-t border-slate-800">
        <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Active Brand Fonts</h4>
        <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Heading Font:</span>
            <span className="font-bold text-slate-200">{brandHeadingFont}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Body Font:</span>
            <span className="font-bold text-slate-200">{brandBodyFont}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
