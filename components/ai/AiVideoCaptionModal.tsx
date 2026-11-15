'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Video,
  Upload,
  Play,
  RotateCcw,
  Check,
  Copy,
  Edit3,
  X,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Trash2,
  ArrowRight,
  ExternalLink,
  ChevronDown,
  Layers,
  FileVideo,
  Hash,
  Tag,
  Info,
} from 'lucide-react';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import {
  VideoCaptionPlatform,
  VideoProcessingStatus,
  GeneratedVideoContent,
  SampledFrame,
  VideoUnderstandingMetadata,
  VideoAnalysisMode,
} from '@/lib/video-understanding/types';
import { extractRepresentativeVideoFrames } from '@/lib/video-understanding/client-frame-extractor';
import { PLATFORM_LIMITS } from '@/lib/ai/types';

export interface AiVideoCaptionItemInput {
  id: string;
  file?: File | Blob;
  mediaAssetId?: string;
  videoUrl?: string;
  name: string;
  size?: number;
  mimeType?: string;
  thumbnailUrl?: string;
}

export interface AiVideoCaptionResultPayload {
  item: AiVideoCaptionItemInput;
  content: GeneratedVideoContent;
}

interface VideoQueueItem {
  id: string;
  file?: File | Blob;
  mediaAssetId?: string;
  videoUrl?: string;
  name: string;
  size: number;
  mimeType: string;
  thumbnailUrl: string;
  status: VideoProcessingStatus;
  errorMessage?: string;
  content?: GeneratedVideoContent;
  isEditing?: boolean;
  metadata?: VideoUnderstandingMetadata;
  frames?: SampledFrame[];
}

interface AiVideoCaptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlatform?: string;
  initialVideos?: AiVideoCaptionItemInput[];
  onApplyToItem?: (payload: AiVideoCaptionResultPayload) => void;
  onApplyToAll?: (results: AiVideoCaptionResultPayload[]) => void;
}

const PLATFORMS: { id: VideoCaptionPlatform; label: string }[] = [
  { id: 'INSTAGRAM', label: 'Instagram' },
  { id: 'TIKTOK', label: 'TikTok' },
  { id: 'YOUTUBE', label: 'YouTube' },
  { id: 'FACEBOOK', label: 'Facebook' },
  { id: 'LINKEDIN', label: 'LinkedIn' },
  { id: 'X', label: 'X (Twitter)' },
  { id: 'PINTEREST', label: 'Pinterest' },
];

export function AiVideoCaptionModal({
  isOpen,
  onClose,
  initialPlatform = 'INSTAGRAM',
  initialVideos = [],
  onApplyToItem,
  onApplyToAll,
}: AiVideoCaptionModalProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [platform, setPlatform] = useState<VideoCaptionPlatform>('INSTAGRAM');
  const [analysisMode, setAnalysisMode] = useState<VideoAnalysisMode>('FAST');
  const [items, setItems] = useState<VideoQueueItem[]>([]);
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [creditsRemaining, setCreditsRemaining] = useState<number | null>(null);
  const [providerConfigured, setProviderConfigured] = useState<boolean | null>(null);
  const [customContext, setCustomContext] = useState('');
  const [overallProgress, setOverallProgress] = useState<{ completed: number; total: number } | null>(null);
  const prevOpenRef = useRef(false);

  // Sync initial configuration only when modal opens or initialPlatform changes
  useEffect(() => {
    if (isOpen) {
      if (!prevOpenRef.current) {
        if (initialPlatform) {
          const found = PLATFORMS.find((p) => p.id.toUpperCase() === initialPlatform.toUpperCase());
          if (found) setPlatform(found.id);
        }

        if (initialVideos && initialVideos.length > 0) {
          const mapped: VideoQueueItem[] = initialVideos.map((v) => ({
            id: v.id,
            file: v.file,
            mediaAssetId: v.mediaAssetId,
            videoUrl: v.videoUrl,
            name: v.name,
            size: v.size || 0,
            mimeType: v.mimeType || 'video/mp4',
            thumbnailUrl: v.thumbnailUrl || '',
            status: 'Pending',
          }));
          setItems(mapped);
        } else {
          setItems([]);
        }

        fetchCreditBalance();
      }
    }
    prevOpenRef.current = isOpen;
  }, [isOpen, initialPlatform, initialVideos]);

  const fetchCreditBalance = async () => {
    try {
      const res = await fetch('/api/ai/video-caption');
      if (res.ok) {
        const data = await res.json();
        setCreditsRemaining(data.creditsRemaining);
        if (typeof data.providerConfigured === 'boolean') {
          setProviderConfigured(data.providerConfigured);
        }
      }
    } catch {}
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const newItems: VideoQueueItem[] = files
      .filter((f) => f.type.startsWith('video/') || f.name.match(/\.(mp4|mov|webm)$/i))
      .map((f) => ({
        id: 'vid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        file: f,
        name: f.name,
        size: f.size,
        mimeType: f.type || 'video/mp4',
        thumbnailUrl: '',
        status: 'Pending',
      }));

    setItems((prev) => [...prev, ...newItems]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  /**
   * Process a single video item through frame extraction and AI understanding
   */
  const processSingleItem = async (
    item: VideoQueueItem,
    targetPlatform: VideoCaptionPlatform,
    mode: VideoAnalysisMode
  ): Promise<GeneratedVideoContent> => {
    // 1. Frame Extraction (Analyzing stage)
    updateItemStatus(item.id, 'Analyzing');

    let frames: SampledFrame[] = item.frames || [];
    let meta: VideoUnderstandingMetadata = item.metadata || {
      filename: item.name,
      size: item.size,
      mimeType: item.mimeType,
    };
    let thumbUrl = item.thumbnailUrl;

    if (frames.length === 0) {
      const hasValidBlob = item.file && item.file instanceof Blob && item.file.size > 0;
      const videoSource = hasValidBlob ? item.file : (item.videoUrl || null);

      if (!videoSource) {
        throw new Error('Video source file or URL is missing.');
      }

      try {
        const extracted = await extractRepresentativeVideoFrames(videoSource, item.name, mode);
        frames = extracted.frames;
        meta = extracted.metadata;
        thumbUrl = extracted.thumbnailUrl;
      } catch (extractErr: any) {
        // If direct extraction via videoUrl failed, fallback to fetching as Blob
        if (typeof videoSource === 'string') {
          try {
            const resp = await fetch(videoSource);
            if (!resp.ok) {
              throw new Error(`Failed to load video from URL (${resp.status} ${resp.statusText})`);
            }
            const blob = await resp.blob();
            const extracted = await extractRepresentativeVideoFrames(blob, item.name, mode);
            frames = extracted.frames;
            meta = extracted.metadata;
            thumbUrl = extracted.thumbnailUrl;
          } catch (fetchErr: any) {
            throw new Error(fetchErr?.message || extractErr?.message || 'Video frame extraction failed.');
          }
        } else {
          throw extractErr;
        }
      }
    }

    // Update with extracted metadata & thumbnail
    setItems((prev) =>
      prev.map((i) =>
        i.id === item.id
          ? {
              ...i,
              frames,
              metadata: meta,
              thumbnailUrl: thumbUrl || i.thumbnailUrl,
            }
          : i
      )
    );

    // 2. Caption Generation stage
    updateItemStatus(item.id, 'Generating Caption');

    const apiRes = await fetch('/api/ai/video-caption', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        videoMetadata: meta,
        frames: frames.map((f) => ({
          timestamp: f.timestamp,
          base64: f.base64,
          mimeType: f.mimeType,
        })),
        platform: targetPlatform,
        mode,
        contextPrompt: customContext.trim() || undefined,
        idempotencyKey: `vcap_${item.id}_${Date.now()}`,
      }),
    });

    const data = await apiRes.json();
    if (!apiRes.ok || !data.success) {
      throw new Error(data.error || 'Video analysis request failed.');
    }

    if (typeof data.creditsRemaining === 'number') {
      setCreditsRemaining(data.creditsRemaining);
    }

    return data.result as GeneratedVideoContent;
  };

  const updateItemStatus = (id: string, status: VideoProcessingStatus, error?: string) => {
    setItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, status, errorMessage: error } : i))
    );
  };

  /**
   * Main Batch Trigger: Generates AI Captions for all pending or failed items
   */
  const handleGenerateAll = async () => {
    if (isProcessingBatch) return;
    const eligibleItems = items.filter((i) => i.status !== 'Completed');
    if (eligibleItems.length === 0) return;

    setIsProcessingBatch(true);
    setOverallProgress({ completed: 0, total: eligibleItems.length });

    let completedCounter = 0;
    // Process with controlled concurrency of 2 to balance throughput and server rate limits
    const concurrency = 2;
    const queue = [...eligibleItems];

    const worker = async () => {
      while (queue.length > 0) {
        const current = queue.shift();
        if (!current) break;

        try {
          const generated = await processSingleItem(current, platform, analysisMode);
          setItems((prev) =>
            prev.map((i) =>
              i.id === current.id
                ? {
                    ...i,
                    status: 'Completed',
                    content: generated,
                    errorMessage: undefined,
                  }
                : i
            )
          );
        } catch (err: any) {
          console.error(`Video generation error for ${current.name}:`, err);
          updateItemStatus(current.id, 'Failed', err?.message || 'Failed to analyze video');
        } finally {
          completedCounter++;
          setOverallProgress({ completed: completedCounter, total: eligibleItems.length });
        }
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, eligibleItems.length) }, () => worker());
    await Promise.all(workers);

    setIsProcessingBatch(false);
  };

  /**
   * Retry single item
   */
  const handleRetryItem = async (item: VideoQueueItem) => {
    try {
      const generated = await processSingleItem(item, platform, analysisMode);
      setItems((prev) =>
        prev.map((i) =>
          i.id === item.id
            ? {
                ...i,
                status: 'Completed',
                content: generated,
                errorMessage: undefined,
              }
            : i
        )
      );
    } catch (err: any) {
      updateItemStatus(item.id, 'Failed', err?.message || 'Failed to analyze video');
    }
  };

  /**
   * Field Editing Handlers
   */
  const handleUpdateContentField = (
    itemId: string,
    field: keyof GeneratedVideoContent,
    value: any
  ) => {
    setItems((prev) =>
      prev.map((i) => {
        if (i.id !== itemId || !i.content) return i;
        return {
          ...i,
          content: {
            ...i.content,
            [field]: value,
          },
        };
      })
    );
  };

  /**
   * Copy Formatted Bundle
   */
  const handleCopyContent = (item: VideoQueueItem) => {
    if (!item.content) return;
    const text = `${item.content.title}\n\n${item.content.caption}\n\n${item.content.hashtags.join(' ')}`;
    navigator.clipboard.writeText(text);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  /**
   * Use in Create Post Action:
   * Transfers video & generated content to Create Post composer
   */
  const handleUseInCreatePost = (item: VideoQueueItem) => {
    if (!item.content) return;

    if (onApplyToItem) {
      onApplyToItem({
        item: {
          id: item.id,
          file: item.file,
          mediaAssetId: item.mediaAssetId,
          videoUrl: item.videoUrl,
          name: item.name,
          size: item.size,
          mimeType: item.mimeType,
          thumbnailUrl: item.thumbnailUrl,
        },
        content: item.content,
      });
      onClose();
      return;
    }

    // Default router flow: Save draft in sessionStorage and navigate
    const draft = {
      mediaFile: {
        id: item.mediaAssetId || item.id,
        url: item.videoUrl || '',
        thumbnailUrl: item.thumbnailUrl,
        name: item.name,
        size: item.size,
        mimeType: item.mimeType,
      },
      title: item.content.title,
      masterCaption: `${item.content.caption}\n\n${item.content.hashtags.join(' ')}`.trim(),
      syncCaptions: true,
      platformSettings: {
        [platform]: {
          caption: item.content.caption,
          hashtags: item.content.hashtags.join(' '),
          youtubeTitle: item.content.title,
        },
      },
    };

    if (typeof window !== 'undefined') {
      sessionStorage.setItem('smos:create-post-composer', JSON.stringify(draft));
    }
    onClose();
    router.push('/create-post');
  };

  /**
   * Apply All Results (e.g. for Bulk Upload page)
   */
  const handleApplyAllCompleted = () => {
    const completedItems = items.filter((i) => i.status === 'Completed' && i.content);
    if (completedItems.length === 0) return;

    if (onApplyToAll) {
      const payloads: AiVideoCaptionResultPayload[] = completedItems.map((i) => ({
        item: {
          id: i.id,
          file: i.file,
          mediaAssetId: i.mediaAssetId,
          videoUrl: i.videoUrl,
          name: i.name,
          size: i.size,
          mimeType: i.mimeType,
          thumbnailUrl: i.thumbnailUrl,
        },
        content: i.content!,
      }));
      onApplyToAll(payloads);
      onClose();
    }
  };

  if (!isOpen) return null;

  const completedCount = items.filter((i) => i.status === 'Completed').length;
  const pendingCount = items.filter((i) => i.status !== 'Completed').length;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="relative w-full max-w-5xl bg-white rounded-3xl shadow-2xl border border-slate-200/90 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header Bar */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-orange-50/60 to-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#F16A21] to-[#FF8C4B] text-white flex items-center justify-center shadow-md shadow-orange-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
                  AI Video Caption Generator
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-[#F16A21]">
                  Vision & Audio AI
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                  English Only
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Analyzes key video frames & speech to generate platform-specific titles, captions, and hashtags.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {creditsRemaining !== null && (
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-50 border border-orange-200/80 text-xs font-bold text-orange-900">
                <Sparkles className="w-3.5 h-3.5 text-[#F16A21]" />
                <span>{creditsRemaining} Credits</span>
              </div>
            )}
            <button
              onClick={onClose}
              disabled={isProcessingBatch}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Configuration Bar */}
        <div className="px-6 py-3.5 bg-slate-50/80 border-b border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
          {/* Platform Selector */}
          <div className="sm:col-span-6 flex items-center gap-2">
            <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Target Platform:</span>
            <div className="flex items-center gap-1 overflow-x-auto py-1 scrollbar-none">
              {PLATFORMS.map((p) => {
                const isSelected = platform === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setPlatform(p.id)}
                    disabled={isProcessingBatch}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 ${
                      isSelected
                        ? 'bg-[#F16A21] text-white shadow-xs'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <PlatformIcon platform={p.id} className="w-3.5 h-3.5" />
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Analysis Mode & Context */}
          <div className="sm:col-span-6 flex items-center justify-end gap-2.5">
            <div className="flex items-center gap-1.5 bg-white px-2 py-1 rounded-xl border border-slate-200 text-xs">
              <span className="text-[11px] font-bold text-slate-500">Mode:</span>
              <button
                onClick={() => setAnalysisMode('FAST')}
                disabled={isProcessingBatch}
                className={`px-2 py-0.5 rounded-lg text-xs font-bold transition-colors ${
                  analysisMode === 'FAST' ? 'bg-orange-500 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Fast (3 Frames)
              </button>
              <button
                onClick={() => setAnalysisMode('DEEP')}
                disabled={isProcessingBatch}
                className={`px-2 py-0.5 rounded-lg text-xs font-bold transition-colors ${
                  analysisMode === 'DEEP' ? 'bg-orange-500 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Deep (5 Frames)
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer shadow-2xs transition-all">
              <Upload className="w-3.5 h-3.5 text-orange-500" />
              <span>Add Videos</span>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/mp4,video/quicktime,video/webm"
                onChange={handleFileUpload}
                className="hidden"
                disabled={isProcessingBatch}
              />
            </label>
          </div>
        </div>

        {/* Overall Batch Progress Indicator */}
        {overallProgress && isProcessingBatch && (
          <div className="px-6 py-2.5 bg-orange-500/10 border-b border-orange-200 flex items-center justify-between text-xs font-bold text-orange-900 animate-pulse">
            <div className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#F16A21]" />
              <span>
                Processing video batch ({overallProgress.completed} of {overallProgress.total} completed)
              </span>
            </div>
            <span>{Math.round((overallProgress.completed / Math.max(1, overallProgress.total)) * 100)}%</span>
          </div>
        )}

        {/* Unconfigured Provider Notice */}
        {providerConfigured === false && (
          <div className="mx-6 mt-4 p-3.5 rounded-2xl bg-amber-50 border border-amber-200/80 flex items-start gap-3 text-amber-900 text-xs">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed">
              <span className="font-bold">AI Video Captioning Requires Setup:</span>{' '}
              Neither <code className="font-mono bg-amber-100 px-1 py-0.5 rounded text-[11px]">GEMINI_API_KEY</code> nor{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded text-[11px]">OPENAI_API_KEY</code> is configured in the environment. Add your API key to your local environment variables to run live video analysis.
            </div>
          </div>
        )}

        {/* Content Area / Video Queue List */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {items.length === 0 ? (
            <div className="py-16 text-center border-2 border-dashed border-slate-200 rounded-3xl bg-slate-50/50 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-orange-100 text-[#F16A21] flex items-center justify-center mx-auto shadow-inner">
                <FileVideo className="w-7 h-7" />
              </div>
              <h3 className="text-sm font-bold text-slate-800">No videos selected</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                Upload one or multiple MP4, QuickTime (MOV), or WebM videos to generate instant platform-tailored titles, descriptions, captions, and hashtags.
              </p>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F16A21] text-white text-xs font-bold shadow-xs hover:bg-[#D95610] transition-colors"
              >
                <Upload className="w-4 h-4" /> Choose Videos
              </button>
            </div>
          ) : (
            items.map((item, idx) => {
              const statusColors: Record<VideoProcessingStatus, { bg: string; text: string; icon: any }> = {
                Pending: { bg: 'bg-slate-100', text: 'text-slate-600', icon: Layers },
                Analyzing: { bg: 'bg-blue-100', text: 'text-blue-700', icon: Loader2 },
                'Generating Caption': { bg: 'bg-amber-100', text: 'text-amber-800', icon: Sparkles },
                Completed: { bg: 'bg-emerald-100', text: 'text-emerald-800', icon: CheckCircle2 },
                Failed: { bg: 'bg-rose-100', text: 'text-rose-800', icon: AlertCircle },
              };

              const currentStatus = statusColors[item.status] || statusColors.Pending;
              const StatusIcon = currentStatus.icon;

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border transition-all overflow-hidden ${
                    item.status === 'Completed'
                      ? 'border-emerald-200 bg-white shadow-xs'
                      : item.status === 'Failed'
                      ? 'border-rose-200 bg-rose-50/20'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  {/* Item Header */}
                  <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/40">
                    <div className="flex items-center gap-3">
                      {/* Thumbnail or placeholder */}
                      <div className="w-12 h-12 rounded-xl bg-slate-900 flex items-center justify-center overflow-hidden shrink-0 relative border border-slate-200">
                        {item.thumbnailUrl ? (
                          <img src={item.thumbnailUrl} alt={item.name} className="w-full h-full object-cover" />
                        ) : (
                          <Video className="w-6 h-6 text-slate-400" />
                        )}
                        <span className="absolute bottom-1 right-1 text-[8px] font-bold text-white bg-black/60 px-1 rounded">
                          #{idx + 1}
                        </span>
                      </div>

                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-bold text-slate-900 truncate max-w-xs sm:max-w-md" title={item.name}>
                            {item.name}
                          </p>
                          {item.metadata?.aspectRatio && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-200 text-slate-700">
                              {item.metadata.aspectRatio}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-500">
                          {item.size > 0 && <span>{(item.size / (1024 * 1024)).toFixed(1)} MB</span>}
                          {item.metadata?.duration && <span>• ~{Math.round(item.metadata.duration)}s</span>}
                          {item.frames && item.frames.length > 0 && (
                            <span>• {item.frames.length} frames sampled</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Status Badge & Individual Actions */}
                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${currentStatus.bg} ${currentStatus.text}`}
                      >
                        <StatusIcon
                          className={`w-3.5 h-3.5 ${
                            item.status === 'Analyzing' || item.status === 'Generating Caption'
                              ? 'animate-spin'
                              : ''
                          }`}
                        />
                        {item.status}
                      </span>

                      {item.status === 'Failed' && (
                        <button
                          onClick={() => handleRetryItem(item)}
                          disabled={isProcessingBatch}
                          className="px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1 shadow-2xs"
                        >
                          <RotateCcw className="w-3 h-3" /> Retry
                        </button>
                      )}

                      {item.status === 'Completed' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() =>
                              setItems((prev) =>
                                prev.map((i) => (i.id === item.id ? { ...i, isEditing: !i.isEditing } : i))
                              )
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 text-[11px] font-bold flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> {item.isEditing ? 'Done' : 'Edit'}
                          </button>
                          <button
                            onClick={() => handleCopyContent(item)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 text-[11px] font-bold flex items-center gap-1"
                          >
                            {copiedId === item.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                            {copiedId === item.id ? 'Copied!' : 'Copy'}
                          </button>
                          <button
                            onClick={() => handleUseInCreatePost(item)}
                            className="px-3 py-1 rounded-lg bg-[#F16A21] hover:bg-[#D95610] text-white text-[11px] font-bold flex items-center gap-1 shadow-2xs"
                          >
                            Use in Create Post <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      {!isProcessingBatch && item.status !== 'Analyzing' && item.status !== 'Generating Caption' && (
                        <button
                          onClick={() => handleRemoveItem(item.id)}
                          className="p-1 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50"
                          title="Remove video"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Error Notification */}
                  {item.status === 'Failed' && item.errorMessage && (
                    <div className="p-3 bg-rose-50 border-b border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{item.errorMessage}</span>
                    </div>
                  )}

                  {/* Completed Results Display / In-Place Editing */}
                  {item.status === 'Completed' && item.content && (
                    <div className="p-4 space-y-3 bg-white">
                      {/* Visual summary note */}
                      {item.content.visualSummary && (
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px] text-slate-600 flex items-start gap-2">
                          <Info className="w-3.5 h-3.5 text-orange-500 shrink-0 mt-0.5" />
                          <span>
                            <strong className="text-slate-800">Visual Insights:</strong> {item.content.visualSummary}
                          </span>
                        </div>
                      )}

                      {/* Video Title */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center justify-between">
                          <span>Video Title</span>
                          <span className="text-slate-400 font-normal">
                            {item.content.title.length} characters
                          </span>
                        </label>
                        {item.isEditing ? (
                          <input
                            type="text"
                            value={item.content.title}
                            onChange={(e) => handleUpdateContentField(item.id, 'title', e.target.value)}
                            className="w-full text-xs font-bold text-slate-900 p-2 rounded-lg border border-orange-300 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                          />
                        ) : (
                          <p className="text-xs font-bold text-slate-900 bg-slate-50/70 p-2 rounded-lg border border-slate-100">
                            {item.content.title}
                          </p>
                        )}
                      </div>

                      {/* Social Media Caption */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center justify-between">
                          <span>Social Media Caption ({platform})</span>
                          <span className="text-slate-400 font-normal">
                            {item.content.caption.length} / {PLATFORM_LIMITS[platform]?.captionMax || 2200}
                          </span>
                        </label>
                        {item.isEditing ? (
                          <textarea
                            rows={3}
                            value={item.content.caption}
                            onChange={(e) => handleUpdateContentField(item.id, 'caption', e.target.value)}
                            className="w-full text-xs text-slate-800 p-2 rounded-lg border border-orange-300 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                          />
                        ) : (
                          <p className="text-xs text-slate-800 whitespace-pre-wrap bg-slate-50/70 p-2.5 rounded-lg border border-slate-100 leading-relaxed">
                            {item.content.caption}
                          </p>
                        )}
                      </div>

                      {/* Video Description (for YouTube / Pinterest / Long form) */}
                      {(platform === 'YOUTUBE' || platform === 'PINTEREST') && (
                        <div className="space-y-1">
                          <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                            Full Video Description
                          </label>
                          {item.isEditing ? (
                            <textarea
                              rows={2}
                              value={item.content.description}
                              onChange={(e) => handleUpdateContentField(item.id, 'description', e.target.value)}
                              className="w-full text-xs text-slate-800 p-2 rounded-lg border border-orange-300 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                            />
                          ) : (
                            <p className="text-xs text-slate-700 whitespace-pre-wrap bg-slate-50/70 p-2 rounded-lg border border-slate-100">
                              {item.content.description}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Hashtags & Keywords Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {/* Hashtags */}
                        <div className="space-y-1">
                          <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                            <Hash className="w-3 h-3 text-[#F16A21]" /> Hashtags ({item.content.hashtags.length})
                          </label>
                          {item.isEditing ? (
                            <input
                              type="text"
                              value={item.content.hashtags.join(' ')}
                              onChange={(e) =>
                                handleUpdateContentField(
                                  item.id,
                                  'hashtags',
                                  e.target.value.split(/\s+/).filter(Boolean)
                                )
                              }
                              className="w-full text-xs text-slate-800 p-2 rounded-lg border border-orange-300"
                            />
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {item.content.hashtags.map((tag, tIdx) => (
                                <span
                                  key={tIdx}
                                  className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-orange-50 text-orange-800 border border-orange-200/60"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Keywords */}
                        <div className="space-y-1">
                          <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                            <Tag className="w-3 h-3 text-slate-400" /> Keywords & SEO
                          </label>
                          <div className="flex flex-wrap gap-1">
                            {item.content.keywords.map((kw, kIdx) => (
                              <span
                                key={kIdx}
                                className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-slate-700"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {items.length > 0 && (
              <span>
                <strong>{items.length}</strong> video{items.length > 1 ? 's' : ''} loaded •{' '}
                <span className="text-emerald-700 font-bold">{completedCount} Completed</span>
                {pendingCount > 0 && <span> • {pendingCount} Pending</span>}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 self-end sm:self-auto">
            <button
              onClick={onClose}
              disabled={isProcessingBatch}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 transition-colors"
            >
              Cancel
            </button>

            {onApplyToAll && completedCount > 0 && (
              <button
                onClick={handleApplyAllCompleted}
                className="px-4 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition-colors"
              >
                Apply All {completedCount} to Bulk Upload
              </button>
            )}

            <button
              onClick={handleGenerateAll}
              disabled={isProcessingBatch || pendingCount === 0}
              className={`px-5 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-md flex items-center gap-2 transition-all ${
                isProcessingBatch || pendingCount === 0
                  ? 'bg-slate-300 cursor-not-allowed shadow-none'
                  : 'bg-gradient-to-r from-[#F16A21] to-[#FF8C4B] hover:shadow-orange-500/25 hover:scale-[1.01]'
              }`}
            >
              {isProcessingBatch ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing & Generating...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Generate AI Captions {pendingCount > 0 ? `(${pendingCount})` : ''}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
