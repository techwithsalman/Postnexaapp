'use client';

import React from 'react';
import Link from 'next/link';
import { Palette, Sparkles, ExternalLink, Image as ImageIcon, Check } from 'lucide-react';
import { BrandKitDetail } from '@/lib/studio/fabric-types';

interface BrandKitPanelProps {
  brandKit: BrandKitDetail | null;
  onApplyBrandKit: () => void;
  onInsertLogo: (logoUrl: string) => void;
}

export default function BrandKitPanel({ brandKit, onApplyBrandKit, onInsertLogo }: BrandKitPanelProps) {
  if (!brandKit) {
    return (
      <div className="p-6 text-center space-y-3 select-none">
        <Palette className="w-8 h-8 text-slate-400 mx-auto" />
        <h4 className="text-xs font-bold text-slate-300">No Brand Kit Loaded</h4>
        <p className="text-xs text-slate-400">Configure your brand identity in the Brand Kit settings page.</p>
        <Link
          href="/studio/brand-kit"
          className="inline-flex items-center gap-1.5 text-xs text-orange-400 hover:text-orange-300 font-bold"
        >
          Open Brand Kit Manager <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  const colors = [
    { label: 'Primary Brand Color', value: brandKit.primaryColor },
    { label: 'Secondary / Dark', value: brandKit.secondaryColor },
    { label: 'Accent / Highlight', value: brandKit.accentColor },
    { label: 'Background Default', value: brandKit.backgroundColor },
  ];

  return (
    <div className="p-4 space-y-5 select-none">
      <div>
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">{brandKit.name}</h3>
          <Link
            href="/studio/brand-kit"
            className="text-[10px] text-orange-400 hover:text-orange-300 font-bold flex items-center gap-1"
          >
            EDIT <ExternalLink className="w-3 h-3" />
          </Link>
        </div>
        <p className="text-xs text-slate-400">Transform any template instantly into your brand identity.</p>
      </div>

      {/* 1-Click Apply Button */}
      <button
        onClick={onApplyBrandKit}
        className="w-full flex items-center justify-center gap-2 p-3.5 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white font-extrabold text-xs shadow-lg shadow-orange-950/40 transition-all group"
      >
        <Sparkles className="w-4 h-4 text-amber-200 group-hover:scale-110 transition-transform" />
        <span>1-Click Apply Brand to Design</span>
      </button>

      {/* Brand Palette */}
      <div className="space-y-2 pt-2 border-t border-slate-800">
        <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Color Palette</label>
        <div className="space-y-1.5">
          {colors.map((c, i) => (
            <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-slate-900 border border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-md border border-slate-700" style={{ backgroundColor: c.value }} />
                <span className="text-xs text-slate-200 font-medium">{c.label}</span>
              </div>
              <span className="text-xs text-slate-400 font-mono">{c.value}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Brand Typography */}
      <div className="space-y-2 pt-2 border-t border-slate-800">
        <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Typography Pairings</label>
        <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Heading Font:</span>
            <span className="font-bold text-slate-200">{brandKit.fontHeading}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Body Font:</span>
            <span className="font-bold text-slate-200">{brandKit.fontBody}</span>
          </div>
        </div>
      </div>

      {/* Brand Logo */}
      {brandKit.logoUrl && (
        <div className="space-y-2 pt-2 border-t border-slate-800">
          <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Brand Logo</label>
          <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={brandKit.logoUrl} alt="Logo" className="max-h-8 max-w-[120px] object-contain" />
            <button
              onClick={() => onInsertLogo(brandKit.logoUrl!)}
              className="px-2.5 py-1 rounded bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-bold"
            >
              Insert Logo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
