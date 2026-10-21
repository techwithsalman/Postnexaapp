'use client';

import React, { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  X,
  Download,
  CloudUpload,
  Share2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Info,
} from 'lucide-react';
import { buildExportFilename, formatBytes } from '@/lib/studio/canvas-utils';
import { PLATFORM_PUBLISH_CAPABILITIES } from '@/lib/studio/fabric-types';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectTitle: string;
  projectId: string;
  canvasWidth?: number;
  canvasHeight?: number;
  currentCategory?: string;
  onExportBlob: (
    format: 'png' | 'jpeg' | 'webp',
    quality: number,
    multiplier: number,
    targetPresetWidth?: number,
    targetPresetHeight?: number
  ) => Promise<Blob>;
  onExportDataURL: (
    format: 'png' | 'jpeg' | 'webp',
    quality: number,
    multiplier: number,
    targetPresetWidth?: number,
    targetPresetHeight?: number
  ) => string;
}

interface ExportPresetOption {
  key: string;
  label: string;
  platform: string;
  width: number;
  height: number;
  aspect: string;
  directPublish: boolean;
  notes: string;
}

export default function ExportModal({
  isOpen,
  onClose,
  projectTitle,
  projectId,
  canvasWidth = 1080,
  canvasHeight = 1080,
  currentCategory = 'INSTAGRAM_POST',
  onExportBlob,
  onExportDataURL,
}: ExportModalProps) {
  const router = useRouter();
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [multiplier, setMultiplier] = useState<number>(1);
  const [targetPresetKey, setTargetPresetKey] = useState<string>('CURRENT');
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Curated list of multi-platform export presets
  const presets: ExportPresetOption[] = useMemo(() => [
    {
      key: 'CURRENT',
      label: `Current Canvas (${canvasWidth}x${canvasHeight})`,
      platform: 'CURRENT',
      width: canvasWidth,
      height: canvasHeight,
      aspect: `${canvasWidth}:${canvasHeight}`,
      directPublish: true,
      notes: 'Exports at exact working artboard dimensions.',
    },
    {
      key: 'INSTAGRAM_POST',
      label: 'Instagram Square (1080x1080)',
      platform: 'INSTAGRAM',
      width: 1080,
      height: 1080,
      aspect: '1:1',
      directPublish: true,
      notes: PLATFORM_PUBLISH_CAPABILITIES.INSTAGRAM.notes,
    },
    {
      key: 'INSTAGRAM_PORTRAIT',
      label: 'Instagram Portrait (1080x1350)',
      platform: 'INSTAGRAM',
      width: 1080,
      height: 1350,
      aspect: '4:5',
      directPublish: true,
      notes: 'Maximum feed real estate on Instagram mobile.',
    },
    {
      key: 'INSTAGRAM_STORY',
      label: 'Instagram Story / Reel (1080x1920)',
      platform: 'INSTAGRAM',
      width: 1080,
      height: 1920,
      aspect: '9:16',
      directPublish: true,
      notes: 'Full-screen vertical format for Stories & Reels.',
    },
    {
      key: 'FACEBOOK_POST',
      label: 'Facebook Post (1200x630)',
      platform: 'FACEBOOK',
      width: 1200,
      height: 630,
      aspect: '1.91:1',
      directPublish: true,
      notes: PLATFORM_PUBLISH_CAPABILITIES.FACEBOOK.notes,
    },
    {
      key: 'LINKEDIN_POST',
      label: 'LinkedIn Post (1200x627)',
      platform: 'LINKEDIN',
      width: 1200,
      height: 627,
      aspect: '1.91:1',
      directPublish: true,
      notes: PLATFORM_PUBLISH_CAPABILITIES.LINKEDIN.notes,
    },
    {
      key: 'PINTEREST_PIN',
      label: 'Pinterest Pin (1000x1500)',
      platform: 'PINTEREST',
      width: 1000,
      height: 1500,
      aspect: '2:3',
      directPublish: true,
      notes: PLATFORM_PUBLISH_CAPABILITIES.PINTEREST.notes,
    },
    {
      key: 'TWITTER_POST',
      label: 'X (Twitter) Post (1200x675)',
      platform: 'TWITTER',
      width: 1200,
      height: 675,
      aspect: '16:9',
      directPublish: true,
      notes: PLATFORM_PUBLISH_CAPABILITIES.TWITTER.notes,
    },
    {
      key: 'TIKTOK_COVER',
      label: 'TikTok Video Cover (1080x1920)',
      platform: 'TIKTOK',
      width: 1080,
      height: 1920,
      aspect: '9:16',
      directPublish: false,
      notes: PLATFORM_PUBLISH_CAPABILITIES.TIKTOK.notes,
    },
    {
      key: 'YOUTUBE_THUMBNAIL',
      label: 'YouTube Thumbnail (1280x720)',
      platform: 'YOUTUBE',
      width: 1280,
      height: 720,
      aspect: '16:9',
      directPublish: false,
      notes: PLATFORM_PUBLISH_CAPABILITIES.YOUTUBE.notes,
    },
  ], [canvasWidth, canvasHeight]);

  const activePreset = useMemo(() => {
    return presets.find((p) => p.key === targetPresetKey) || presets[0];
  }, [presets, targetPresetKey]);

  if (!isOpen) return null;

  // 1. Download directly to device
  const handleDownload = async () => {
    try {
      setIsProcessing(true);
      setErrorMessage(null);
      setStatusMessage('Rendering high-resolution raster image...');

      const targetW = activePreset.key === 'CURRENT' ? undefined : activePreset.width;
      const targetH = activePreset.key === 'CURRENT' ? undefined : activePreset.height;

      const blob = await onExportBlob(format, 0.95, multiplier, targetW, targetH);
      const filename = buildExportFilename(projectTitle, format);

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);

      setStatusMessage(`Downloaded ${format.toUpperCase()} (${formatBytes(blob.size)}) successfully!`);
      setTimeout(() => {
        setIsProcessing(false);
        setStatusMessage(null);
      }, 1500);
    } catch (err: any) {
      console.error('Download error:', err);
      setErrorMessage('Export failed: ' + (err.message || 'Unknown error'));
      setIsProcessing(false);
    }
  };

  // 2. Upload to Cloudflare R2 Media Asset
  const uploadToR2 = async (): Promise<any> => {
    setStatusMessage('Rendering high-res canvas...');
    const targetW = activePreset.key === 'CURRENT' ? undefined : activePreset.width;
    const targetH = activePreset.key === 'CURRENT' ? undefined : activePreset.height;

    const blob = await onExportBlob(format, 0.95, multiplier, targetW, targetH);

    setStatusMessage('Streaming to Cloudflare R2 bucket...');
    const filename = buildExportFilename(projectTitle, format);
    const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
    const file = new File([blob], filename, { type: mime });

    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to upload image to Cloudflare R2.');
    }

    const data = await res.json();
    const media = data.media;

    // Link exportedMediaAssetId and thumbnailUrl to project
    try {
      await fetch(`/api/studio/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exportedMediaAssetId: media.id,
          thumbnailUrl: media.url,
        }),
      });
    } catch {
      // Non-fatal if project patch fails
    }

    return media;
  };

  // 3. Save to Media Library
  const handleSaveToMedia = async () => {
    try {
      setIsProcessing(true);
      setErrorMessage(null);
      const media = await uploadToR2();
      setStatusMessage('Saved to Media Library!');
      setTimeout(() => {
        setIsProcessing(false);
        setStatusMessage(null);
        onClose();
      }, 1200);
    } catch (err: any) {
      console.error('Save to media error:', err);
      setErrorMessage(err.message || 'Failed to save to media library');
      setIsProcessing(false);
    }
  };

  // 4. Create Post Handoff
  const handleSendToComposer = async () => {
    try {
      setIsProcessing(true);
      setErrorMessage(null);
      const media = await uploadToR2();
      setStatusMessage('Handoff to Create Post composer...');

      // Preserve existing draft in sessionStorage/localStorage
      let draft: any = {
        selectedAccountIds: [],
        masterCaption: '',
        syncCaptions: true,
        platformSettings: {},
        mediaFile: null,
        activeTab: 'all',
        previewPlatform: 'INSTAGRAM',
        scheduledDate: '',
        scheduledTime: '',
        timezone: 'UTC',
      };

      try {
        const stored = sessionStorage.getItem('smos:create-post-composer') || localStorage.getItem('smos:create-post-composer');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === 'object') {
            draft = { ...draft, ...parsed };
          }
        }
      } catch (e) {
        console.warn('Could not read existing composer draft:', e);
      }

      // Attach newly exported media file
      draft.mediaFile = {
        id: media.id,
        url: media.url,
        thumbnailUrl: media.thumbnailUrl || media.url,
        name: media.originalName || media.filename || `${projectTitle}.${format}`,
        size: media.size || 0,
        mimeType: media.mimeType || (format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png'),
      };

      // Set fallback caption only if user didn't have one typed
      if (!draft.masterCaption || draft.masterCaption.trim() === '') {
        draft.masterCaption = `Check out our latest design: "${projectTitle}"`;
      }

      try {
        sessionStorage.setItem('smos:create-post-composer', JSON.stringify(draft));
        localStorage.setItem('smos:create-post-composer', JSON.stringify(draft));
      } catch (e) {
        console.warn('Draft persistence warning:', e);
      }

      router.push(`/create-post?fromStudio=true&mediaId=${media.id}`);
    } catch (err: any) {
      console.error('Send to composer error:', err);
      setErrorMessage(err.message || 'Failed to transfer design to composer.');
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden p-6 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-orange-400" />
              <span>Export & Publish Design</span>
            </h3>
            <p className="text-xs text-slate-400">Download, store to R2 media, or handoff to Create Post composer.</p>
          </div>
          <button
            onClick={onClose}
            disabled={isProcessing}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Target Platform Preset */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-300">Target Social Platform & Dimensions</label>
          <select
            value={targetPresetKey}
            onChange={(e) => setTargetPresetKey(e.target.value)}
            disabled={isProcessing}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs font-medium focus:outline-none focus:border-orange-500 transition-colors"
          >
            {presets.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label} — {p.aspect}
              </option>
            ))}
          </select>

          {/* Platform capability pill */}
          <div className="pt-1">
            {activePreset.directPublish ? (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-emerald-300 text-[11px]">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-emerald-200">Direct Publishing Supported: </span>
                  <span>{activePreset.notes}</span>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/30 text-amber-300 text-[11px]">
                <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-amber-200">Video Platform Restriction: </span>
                  <span>{activePreset.notes}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Format Selection */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-300">File Format</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'png', label: 'PNG', desc: 'Lossless graphics' },
              { id: 'jpeg', label: 'JPG', desc: 'Photos & small size' },
              { id: 'webp', label: 'WebP', desc: 'Optimized web' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFormat(f.id as any)}
                disabled={isProcessing}
                className={`p-2.5 rounded-xl border text-center transition-all ${
                  format === f.id
                    ? 'border-orange-500 bg-orange-500/10 text-white font-bold'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-bold">{f.label}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{f.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Multiplier / Resolution */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-300">Resolution Multiplier</label>
          <div className="grid grid-cols-2 gap-2">
            {[
              { mult: 1, label: '1x Standard', desc: `${activePreset.width}x${activePreset.height} px` },
              { mult: 2, label: '2x High-DPI (Retina)', desc: `${activePreset.width * 2}x${activePreset.height * 2} px` },
            ].map((m) => (
              <button
                key={m.mult}
                onClick={() => setMultiplier(m.mult)}
                disabled={isProcessing}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  multiplier === m.mult
                    ? 'border-orange-500 bg-orange-500/10 text-white font-bold'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-bold">{m.label}</div>
                <div className="text-[10px] text-slate-400">{m.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Status indicator */}
        {statusMessage && (
          <div className="p-3 rounded-lg bg-orange-950/30 border border-orange-500/30 text-xs text-orange-300 flex items-center gap-2">
            {isProcessing ? (
              <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            )}
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Error message */}
        {errorMessage && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/40 text-xs text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-semibold">Upload failed: </span>
              <span>{errorMessage}</span>
              <p className="text-[11px] text-red-400 mt-1">Your editable design is completely safe on the canvas. You can retry or download locally.</p>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="space-y-2.5 pt-2 border-t border-slate-800">
          <button
            onClick={handleSendToComposer}
            disabled={isProcessing}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-bold text-sm shadow-lg shadow-orange-950/40 transition-all disabled:opacity-60"
          >
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
            <span>Create Post with Design ➔</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={handleDownload}
              disabled={isProcessing}
              className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition-all disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>Download File</span>
            </button>
            <button
              onClick={handleSaveToMedia}
              disabled={isProcessing}
              className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition-all disabled:opacity-60"
            >
              <CloudUpload className="w-4 h-4" />
              <span>Save to R2 Media</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
