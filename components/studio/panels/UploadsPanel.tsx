'use client';

import React, { useState, useRef } from 'react';
import { Upload, Image as ImageIcon, Search, Loader2, Plus } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/studio/canvas-utils';

interface UploadsPanelProps {
  onInsertImage: (url: string) => void;
  workspaceMedia: any[];
  onRefreshMedia: () => void;
}

export default function UploadsPanel({ onInsertImage, workspaceMedia, onRefreshMedia }: UploadsPanelProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setUploadError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Upload failed');
      }

      const data = await res.json();
      const media = data.media;

      onRefreshMedia();

      const finalUrl = resolveMediaUrl(media?.url || media?.thumbnailUrl || media?.filename);
      if (finalUrl) {
        onInsertImage(finalUrl);
      }
    } catch (err: any) {
      console.error('File upload error:', err);
      setUploadError(err.message || 'Failed to upload image.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const filteredMedia = workspaceMedia.filter((m) =>
    (m.originalName || m.filename || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="p-4 space-y-4 select-none">
      <div>
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Image Uploads & Library</h3>
        <p className="text-xs text-slate-400">Upload product photos or select assets from your Cloudflare R2 gallery.</p>
      </div>

      {/* Upload Button */}
      <div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={handleFileUpload}
          className="hidden"
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-bold text-xs shadow-lg shadow-orange-950/40 transition-all disabled:opacity-60"
        >
          {isUploading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Uploading to R2...</span>
            </>
          ) : (
            <>
              <Upload className="w-4 h-4" />
              <span>Upload New Media</span>
            </>
          )}
        </button>
        {uploadError && <p className="text-[11px] text-red-400 mt-1">{uploadError}</p>}
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          placeholder="Search media library..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-orange-500/60"
        />
      </div>

      {/* Gallery Grid */}
      <div className="pt-2">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Workspace Assets ({filteredMedia.length})
          </span>
        </div>

        {filteredMedia.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/40">
            <ImageIcon className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-xs text-slate-400">No media assets found.</p>
            <p className="text-[10px] text-slate-400 mt-0.5">Upload images above to use in your designs.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 max-h-[380px] overflow-y-auto pr-1">
            {filteredMedia.map((asset) => {
              const mediaUrl = resolveMediaUrl(asset.displayUrl || asset.thumbnailUrl || asset.url || asset.filename);
              return (
                <button
                  key={asset.id}
                  onClick={() => onInsertImage(mediaUrl)}
                  className="group relative aspect-square rounded-lg overflow-hidden border border-slate-800 bg-slate-900 hover:border-orange-500 transition-all text-left"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mediaUrl}
                    alt={asset.originalName || 'Asset'}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    loading="lazy"
                    crossOrigin="anonymous"
                  />
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center p-2">
                    <span className="text-[10px] font-bold text-white bg-orange-600 px-2 py-1 rounded flex items-center gap-1">
                      <Plus className="w-3 h-3" /> Insert
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
