'use client';

import React from 'react';
import { Square, Circle, Triangle, Star, Minus, Tag, ShieldCheck } from 'lucide-react';

interface ElementsPanelProps {
  onAddShape: (type: 'rect' | 'circle' | 'triangle' | 'star' | 'line' | 'badge') => void;
  brandPrimary?: string;
  brandAccent?: string;
}

export default function ElementsPanel({ onAddShape, brandPrimary = '#F16A21', brandAccent = '#FFCE38' }: ElementsPanelProps) {
  const shapes = [
    { id: 'rect', label: 'Rounded Rect', icon: Square, desc: 'Cards & containers' },
    { id: 'circle', label: 'Circle', icon: Circle, desc: 'Badges & avatars' },
    { id: 'triangle', label: 'Triangle', icon: Triangle, desc: 'Pointers & accents' },
    { id: 'star', label: 'Star', icon: Star, desc: 'Ratings & highlights' },
    { id: 'line', label: 'Divider Line', icon: Minus, desc: 'Content separators' },
    { id: 'badge', label: 'Callout Pill', icon: Tag, desc: 'CTA buttons & stickers' },
  ];

  return (
    <div className="p-4 space-y-6 select-none">
      <div>
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Geometric Shapes</h3>
        <p className="text-xs text-slate-400">Click to add vector shapes and decorative containers to your canvas.</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {shapes.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.id}
              onClick={() => onAddShape(s.id as any)}
              className="flex flex-col items-center justify-center p-4 rounded-xl bg-slate-800/60 border border-slate-700/60 hover:border-orange-500/60 hover:bg-slate-800 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-lg bg-slate-900 flex items-center justify-center text-slate-300 group-hover:text-orange-400 group-hover:scale-110 transition-all mb-2">
                <Icon className="w-5 h-5" />
              </div>
              <span className="text-xs font-semibold text-slate-200 group-hover:text-white">{s.label}</span>
              <span className="text-[10px] text-slate-400">{s.desc}</span>
            </button>
          );
        })}
      </div>

      <div className="pt-2 border-t border-slate-800">
        <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Pre-styled CTA Badges</h4>
        <div className="space-y-2">
          <button
            onClick={() => onAddShape('badge')}
            className="w-full flex items-center justify-between p-3 rounded-lg bg-orange-500/10 border border-orange-500/30 hover:bg-orange-500/20 text-orange-400 text-xs font-bold transition-all"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              Primary Action Pill
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded bg-orange-500/20 text-orange-300">ADD</span>
          </button>
        </div>
      </div>
    </div>
  );
}
