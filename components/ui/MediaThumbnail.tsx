import React, { useState } from 'react';
import { Play, FileText } from 'lucide-react';

export interface MediaThumbnailProps {
  mediaAsset: {
    url?: string | null;
    thumbnailUrl?: string | null;
    mimeType?: string | null;
  } | null;
  className?: string;
  iconClassName?: string;
  onClick?: () => void;
  showPlayIcon?: boolean;
}

export function isVideoMedia(mediaAsset?: { url?: string | null; thumbnailUrl?: string | null; mimeType?: string | null } | null): boolean {
  if (!mediaAsset) return false;
  if (mediaAsset.mimeType?.toLowerCase().startsWith('video/')) return true;
  const checkUrl = (url?: string | null) => {
    if (!url) return false;
    const clean = url.toLowerCase().split('?')[0].split('#')[0];
    return clean.endsWith('.mp4') || clean.endsWith('.mov') || clean.endsWith('.webm') || clean.endsWith('.m4v') || clean.endsWith('.avi');
  };
  return checkUrl(mediaAsset.url) || checkUrl(mediaAsset.thumbnailUrl);
}

export function isImageThumbnailUrl(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.toLowerCase().split('?')[0].split('#')[0];
  if (clean.endsWith('.mp4') || clean.endsWith('.mov') || clean.endsWith('.webm') || clean.endsWith('.m4v') || clean.endsWith('.avi')) {
    return false;
  }
  return true;
}

export function MediaThumbnail({
  mediaAsset,
  className = '',
  iconClassName = 'w-6 h-6 opacity-60',
  onClick,
  showPlayIcon = true,
}: MediaThumbnailProps) {
  const [loadError, setLoadError] = useState(false);

  if (!mediaAsset || (!mediaAsset.url && !mediaAsset.thumbnailUrl)) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 text-slate-400 border border-slate-200/60 ${className}`}>
        <FileText className={iconClassName} />
      </div>
    );
  }

  const isVideo = isVideoMedia(mediaAsset);
  const hasValidThumbnail = isImageThumbnailUrl(mediaAsset.thumbnailUrl);
  const hasValidImageUrl = !isVideo && isImageThumbnailUrl(mediaAsset.url);

  const displayImageUrl = hasValidThumbnail ? mediaAsset.thumbnailUrl : (hasValidImageUrl ? mediaAsset.url : null);
  const videoUrl = isVideo && mediaAsset.url ? mediaAsset.url : null;

  const content = (() => {
    // 1. Image Thumbnail available (for image post OR video with poster image)
    if (displayImageUrl && !loadError) {
      return (
        <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={displayImageUrl}
            alt="Media thumbnail"
            className="w-full h-full object-cover"
            onError={() => setLoadError(true)}
          />
          {isVideo && showPlayIcon && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/35 group-hover:bg-slate-900/45 transition-colors">
              <div className="w-7 h-7 rounded-full bg-black/60 backdrop-blur-xs flex items-center justify-center text-white shadow-sm group-hover:scale-110 transition-transform">
                <Play className="w-3.5 h-3.5 fill-white ml-0.5 text-white" />
              </div>
            </div>
          )}
        </div>
      );
    }

    // 2. Video Post without separate image thumbnail: render video first frame
    if (isVideo && videoUrl && !loadError) {
      const videoSrc = videoUrl.includes('#t=') ? videoUrl : `${videoUrl}#t=0.001`;
      return (
        <div className="relative w-full h-full flex items-center justify-center overflow-hidden bg-slate-900">
          <video
            src={videoSrc}
            preload="metadata"
            muted
            playsInline
            className="w-full h-full object-cover pointer-events-none"
            onError={() => setLoadError(true)}
          />
          {showPlayIcon && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/35 group-hover:bg-slate-900/45 transition-colors">
              <div className="w-7 h-7 rounded-full bg-black/60 backdrop-blur-xs flex items-center justify-center text-white shadow-sm group-hover:scale-110 transition-transform">
                <Play className="w-3.5 h-3.5 fill-white ml-0.5 text-white" />
              </div>
            </div>
          )}
        </div>
      );
    }

    // 3. Fallback on error or missing media
    if (isVideo) {
      return (
        <div className="flex flex-col items-center justify-center bg-slate-100 text-slate-500 w-full h-full">
          <Play className={iconClassName} />
        </div>
      );
    }

    return (
      <div className="flex items-center justify-center bg-slate-100 text-slate-400 w-full h-full">
        <FileText className={iconClassName} />
      </div>
    );
  })();

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group relative overflow-hidden focus:outline-none focus:ring-2 focus:ring-[#F16A21]/30 transition-all ${className}`}
        title={isVideo ? 'Click to play video' : 'Click to view media'}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {content}
    </div>
  );
}

