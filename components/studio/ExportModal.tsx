'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { X, Download, CloudUpload, Share2, Loader2, CheckCircle2 } from 'lucide-react';
import { buildExportFilename } from '@/lib/studio/canvas-utils';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectTitle: string;
  projectId: string;
  onExportBlob: (format: 'png' | 'jpeg' | 'webp', quality: number, multiplier: number) => Promise<Blob>;
  onExportDataURL: (format: 'png' | 'jpeg' | 'webp', quality: number, multiplier: number) => string;
}

export default function ExportModal({
  isOpen,
  onClose,
  projectTitle,
  projectId,
  onExportBlob,
  onExportDataURL,
}: ExportModalProps) {
  const router = useRouter();
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [multiplier, setMultiplier] = useState<number>(1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  // 1. Download directly to device
  const handleDownload = async () => {
    try {
      setIsProcessing(true);
      setStatusMessage('Rendering high-res raster image...');

      const dataUrl = onExportDataURL(format, 0.95, multiplier);
      const filename = buildExportFilename(projectTitle, format);

      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setStatusMessage('Downloaded successfully!');
      setTimeout(() => {
        setIsProcessing(false);
        setStatusMessage(null);
      }, 1200);
    } catch (err: any) {
      console.error('Download error:', err);
      setStatusMessage('Export failed: ' + (err.message || 'Unknown error'));
      setIsProcessing(false);
    }
  };

  // 2. Upload to Cloudflare R2 Media Asset
  const uploadToR2 = async (): Promise<any> => {
    setStatusMessage('Rendering canvas blob...');
    const blob = await onExportBlob(format, 0.95, multiplier);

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

    // Patch project to link exportedMediaAssetId and thumbnailUrl
    await fetch(`/api/studio/projects/${projectId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exportedMediaAssetId: media.id,
        thumbnailUrl: media.url,
      }),
    });

    return media;
  };

  // 3. Save to Media Library
  const handleSaveToMedia = async () => {
    try {
      setIsProcessing(true);
      const media = await uploadToR2();
      setStatusMessage('Saved to Media Library!');
      setTimeout(() => {
        setIsProcessing(false);
        setStatusMessage(null);
        onClose();
      }, 1200);
    } catch (err: any) {
      console.error('Save to media error:', err);
      setStatusMessage('Error: ' + err.message);
      setIsProcessing(false);
    }
  };

  // 4. Create Post Handoff
  const handleSendToComposer = async () => {
    try {
      setIsProcessing(true);
      const media = await uploadToR2();
      setStatusMessage('Handoff to Create Post composer...');

      // Save draft into session storage
      try {
        const payload = {
          text: `Check out our latest design: "${projectTitle}"`,
          media: [
            {
              id: media.id,
              url: media.url,
              type: 'image',
              name: media.originalName || media.filename,
            },
          ],
          platforms: ['instagram', 'facebook'],
        };
        sessionStorage.setItem('smos:create-post-composer', JSON.stringify(payload));
      } catch (e) {
        console.warn('Session storage error:', e);
      }

      router.push(`/create-post?fromStudio=true&mediaId=${media.id}`);
    } catch (err: any) {
      console.error('Send to composer error:', err);
      setStatusMessage('Error: ' + err.message);
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden p-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div>
            <h3 className="text-base font-bold text-white">Export & Publish Design</h3>
            <p className="text-xs text-slate-400">Download locally or publish directly to social channels.</p>
          </div>
          <button
            onClick={onClose}
            disabled={isProcessing}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Format Selection */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300">File Format</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'png', label: 'PNG', desc: 'Crisp graphics' },
              { id: 'jpeg', label: 'JPG', desc: 'Photos & small size' },
              { id: 'webp', label: 'WebP', desc: 'Modern web' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFormat(f.id as any)}
                className={`p-3 rounded-xl border text-center transition-all ${
                  format === f.id
                    ? 'border-orange-500 bg-orange-500/10 text-white font-bold'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-sm font-bold">{f.label}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{f.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Multiplier / Resolution */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300">Resolution Multiplier</label>
          <div className="grid grid-cols-2 gap-2">
            {[
              { mult: 1, label: '1x Standard', desc: 'Exact artboard pixels' },
              { mult: 2, label: '2x High-DPI (Retina)', desc: 'Ultra-crisp social export' },
            ].map((m) => (
              <button
                key={m.mult}
                onClick={() => setMultiplier(m.mult)}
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
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" /> : <CheckCircle2 className="w-4 h-4 text-green-400 flex-shrink-0" />}
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Actions */}
        <div className="space-y-2.5 pt-2 border-t border-slate-800">
          <button
            onClick={handleSendToComposer}
            disabled={isProcessing}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-bold text-sm shadow-lg shadow-orange-950/40 transition-all disabled:opacity-60"
          >
            <Share2 className="w-4 h-4" />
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
