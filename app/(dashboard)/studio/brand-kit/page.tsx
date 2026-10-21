'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { AppLayout } from '@/components/layout/AppLayout';
import {
  Tag,
  Palette,
  Upload,
  ArrowLeft,
  Save,
  Check,
  AlertCircle,
  Sparkles,
  Type,
  Globe,
  Share2,
} from 'lucide-react';

const FONT_OPTIONS = [
  'Inter',
  'Roboto',
  'Montserrat',
  'Poppins',
  'Playfair Display',
  'Open Sans',
  'Lato',
  'Oswald',
];

export default function BrandKitPage() {
  const [brandKit, setBrandKit] = useState({
    name: 'Default Brand',
    primaryColor: '#F16A21',
    secondaryColor: '#1E293B',
    accentColor: '#FFCE38',
    backgroundColor: '#FFFFFF',
    fontHeading: 'Inter',
    fontBody: 'Inter',
    logoUrl: '',
    tagline: '',
    website: '',
    handlesJson: '',
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    fetchBrandKit();
  }, []);

  const fetchBrandKit = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/studio/brand-kit');
      if (res.ok) {
        const data = await res.json();
        if (data.brandKit) {
          setBrandKit({
            name: data.brandKit.name || 'Default Brand',
            primaryColor: data.brandKit.primaryColor || '#F16A21',
            secondaryColor: data.brandKit.secondaryColor || '#1E293B',
            accentColor: data.brandKit.accentColor || '#FFCE38',
            backgroundColor: data.brandKit.backgroundColor || '#FFFFFF',
            fontHeading: data.brandKit.fontHeading || 'Inter',
            fontBody: data.brandKit.fontBody || 'Inter',
            logoUrl: data.brandKit.logoUrl || '',
            tagline: data.brandKit.tagline || '',
            website: data.brandKit.website || '',
            handlesJson: data.brandKit.handlesJson || '',
          });
        }
      }
    } catch (err) {
      console.error('Failed to load brand kit:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (res.ok) {
        const data = await res.json();
        setBrandKit((prev) => ({
          ...prev,
          logoUrl: data.media.url || data.media.thumbnailUrl || data.media.filename,
        }));
      } else {
        alert('Failed to upload logo.');
      }
    } catch (err) {
      console.error('Logo upload error:', err);
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);
    setErrorMessage('');

    try {
      const res = await fetch('/api/studio/brand-kit', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(brandKit),
      });

      if (res.ok) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
      } else {
        const data = await res.json();
        setErrorMessage(data?.error || 'Failed to save brand kit.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Network error.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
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
                <Tag className="w-6 h-6 text-orange-600" />
                Workspace Brand Kit
              </h1>
              <p className="text-xs text-slate-500">
                Configure your brand identity once and apply it with 1-click across all studio designs.
              </p>
            </div>
          </div>

          <Link
            href="/studio"
            className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl shadow-2xs transition-colors"
          >
            Studio Hub
          </Link>
        </div>

        {/* Content Form & Live Mockup */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Settings Column */}
          <form onSubmit={handleSave} className="lg:col-span-7 space-y-5">
            {/* General Info Card */}
            <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-4">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Tag className="w-4 h-4 text-orange-600" />
                Brand Identity
              </h2>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Brand Name</label>
                  <input
                    type="text"
                    value={brandKit.name}
                    onChange={(e) => setBrandKit({ ...brandKit, name: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                    placeholder="e.g. PostNexa"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tagline or Slogan</label>
                  <input
                    type="text"
                    value={brandKit.tagline}
                    onChange={(e) => setBrandKit({ ...brandKit, tagline: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                    placeholder="e.g. Automated Social Growth Engine"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Website URL</label>
                  <div className="relative">
                    <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={brandKit.website}
                      onChange={(e) => setBrandKit({ ...brandKit, website: e.target.value })}
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                      placeholder="https://postnexa.world"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Colors Card */}
            <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-4">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Palette className="w-4 h-4 text-orange-600" />
                Color Palette
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Primary</label>
                  <div className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-200 bg-slate-50">
                    <input
                      type="color"
                      value={brandKit.primaryColor}
                      onChange={(e) => setBrandKit({ ...brandKit, primaryColor: e.target.value })}
                      className="w-7 h-7 rounded-lg border-0 cursor-pointer bg-transparent"
                    />
                    <input
                      type="text"
                      value={brandKit.primaryColor}
                      onChange={(e) => setBrandKit({ ...brandKit, primaryColor: e.target.value })}
                      className="w-full bg-transparent text-[11px] font-mono uppercase focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Secondary</label>
                  <div className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-200 bg-slate-50">
                    <input
                      type="color"
                      value={brandKit.secondaryColor}
                      onChange={(e) => setBrandKit({ ...brandKit, secondaryColor: e.target.value })}
                      className="w-7 h-7 rounded-lg border-0 cursor-pointer bg-transparent"
                    />
                    <input
                      type="text"
                      value={brandKit.secondaryColor}
                      onChange={(e) => setBrandKit({ ...brandKit, secondaryColor: e.target.value })}
                      className="w-full bg-transparent text-[11px] font-mono uppercase focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Accent</label>
                  <div className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-200 bg-slate-50">
                    <input
                      type="color"
                      value={brandKit.accentColor}
                      onChange={(e) => setBrandKit({ ...brandKit, accentColor: e.target.value })}
                      className="w-7 h-7 rounded-lg border-0 cursor-pointer bg-transparent"
                    />
                    <input
                      type="text"
                      value={brandKit.accentColor}
                      onChange={(e) => setBrandKit({ ...brandKit, accentColor: e.target.value })}
                      className="w-full bg-transparent text-[11px] font-mono uppercase focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Canvas BG</label>
                  <div className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-200 bg-slate-50">
                    <input
                      type="color"
                      value={brandKit.backgroundColor}
                      onChange={(e) => setBrandKit({ ...brandKit, backgroundColor: e.target.value })}
                      className="w-7 h-7 rounded-lg border-0 cursor-pointer bg-transparent"
                    />
                    <input
                      type="text"
                      value={brandKit.backgroundColor}
                      onChange={(e) => setBrandKit({ ...brandKit, backgroundColor: e.target.value })}
                      className="w-full bg-transparent text-[11px] font-mono uppercase focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Typography Card */}
            <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-4">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Type className="w-4 h-4 text-orange-600" />
                Typography Pairings
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Heading Font</label>
                  <select
                    value={brandKit.fontHeading}
                    onChange={(e) => setBrandKit({ ...brandKit, fontHeading: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 font-semibold"
                  >
                    {FONT_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Body Text Font</label>
                  <select
                    value={brandKit.fontBody}
                    onChange={(e) => setBrandKit({ ...brandKit, fontBody: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 font-semibold"
                  >
                    {FONT_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Logo Upload Card */}
            <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-4">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Upload className="w-4 h-4 text-orange-600" />
                Brand Logo (R2 Storage)
              </h2>

              <div className="flex items-center gap-4">
                {brandKit.logoUrl ? (
                  <div className="w-20 h-20 rounded-xl border border-slate-200 p-2 flex items-center justify-center bg-slate-50 relative group">
                    <img src={brandKit.logoUrl} alt="Logo" className="max-w-full max-h-full object-contain" />
                    <button
                      type="button"
                      onClick={() => setBrandKit({ ...brandKit, logoUrl: '' })}
                      className="absolute inset-0 bg-red-600/80 text-white rounded-xl opacity-0 group-hover:opacity-100 flex items-center justify-center text-xs font-bold transition-opacity"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <label className="w-20 h-20 rounded-xl border-2 border-dashed border-slate-300 hover:border-orange-500 bg-slate-50 hover:bg-orange-50/20 flex flex-col items-center justify-center cursor-pointer transition-colors">
                    <Upload className="w-5 h-5 text-slate-400 mb-1" />
                    <span className="text-[10px] font-bold text-slate-500">Upload</span>
                    <input type="file" accept="image/png,image/jpeg,image/svg+xml" onChange={handleLogoUpload} className="hidden" />
                  </label>
                )}

                <div className="space-y-1">
                  <p className="text-xs font-bold text-slate-800">High-Resolution Logo</p>
                  <p className="text-[11px] text-slate-500">
                    Transparent PNG or SVG recommended. Automatically placed on branded canvas designs.
                  </p>
                  {isUploadingLogo && <p className="text-xs font-semibold text-orange-600 animate-pulse">Uploading to R2...</p>}
                </div>
              </div>
            </div>

            {/* Action Bar */}
            <div className="flex items-center justify-between pt-2">
              {saveSuccess && (
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                  <Check className="w-4 h-4" /> Brand Kit saved successfully!
                </div>
              )}
              {errorMessage && (
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-600">
                  <AlertCircle className="w-4 h-4" /> {errorMessage}
                </div>
              )}
              {!saveSuccess && !errorMessage && <div />}

              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold shadow-xs transition-all"
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'Saving...' : 'Save Brand Kit'}
              </button>
            </div>
          </form>

          {/* Live Preview Column */}
          <div className="lg:col-span-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              Live Brand Application Preview
            </h2>

            {/* Social Post Graphic Simulation */}
            <div
              className="p-6 rounded-2xl border shadow-sm space-y-5 transition-all duration-300"
              style={{
                backgroundColor: brandKit.backgroundColor || '#FFFFFF',
                borderColor: brandKit.primaryColor || '#F16A21',
              }}
            >
              {/* Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  {brandKit.logoUrl ? (
                    <img src={brandKit.logoUrl} alt="Brand Logo" className="h-7 w-auto object-contain" />
                  ) : (
                    <div
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold"
                      style={{ backgroundColor: brandKit.primaryColor }}
                    >
                      {brandKit.name.charAt(0)}
                    </div>
                  )}
                  <div>
                    <p
                      className="text-xs font-bold leading-none"
                      style={{ color: brandKit.secondaryColor, fontFamily: brandKit.fontHeading }}
                    >
                      {brandKit.name}
                    </p>
                    {brandKit.tagline && (
                      <p className="text-[10px] text-slate-400 mt-0.5">{brandKit.tagline}</p>
                    )}
                  </div>
                </div>

                <span
                  className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                  style={{
                    backgroundColor: `${brandKit.accentColor}20`,
                    color: brandKit.primaryColor,
                  }}
                >
                  FEATURED
                </span>
              </div>

              {/* Main Headline */}
              <div className="space-y-2 py-2">
                <h3
                  className="text-xl font-extrabold tracking-tight leading-tight"
                  style={{
                    color: brandKit.primaryColor,
                    fontFamily: brandKit.fontHeading,
                  }}
                >
                  Automate Your Growth With Consistent Branding
                </h3>
                <p
                  className="text-xs leading-relaxed"
                  style={{
                    color: brandKit.secondaryColor,
                    fontFamily: brandKit.fontBody,
                    opacity: 0.85,
                  }}
                >
                  Apply this color palette and typography instantly to any template with the one-click "Apply Brand" button in PostNexa Studio.
                </p>
              </div>

              {/* CTA Badge Mockup */}
              <div className="pt-2 flex items-center justify-between border-t border-slate-100/60">
                <div
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-xs"
                  style={{ backgroundColor: brandKit.primaryColor }}
                >
                  EXPLORE STUDIO →
                </div>
                {brandKit.website && (
                  <span className="text-[10px] font-mono text-slate-400">{brandKit.website}</span>
                )}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-orange-50/60 border border-orange-200/60 text-xs text-orange-800 leading-relaxed">
              💡 <strong>How it works in the editor:</strong> When you open any template in PostNexa Studio, clicking <strong>"Apply Brand"</strong> automatically maps your primary, secondary, and accent colors to headings, body copy, and badges without altering your layout.
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
