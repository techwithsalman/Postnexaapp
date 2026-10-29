'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import { MediaThumbnail, isVideoMedia } from '@/components/ui/MediaThumbnail';
import {
  getStatusColorClasses,
  sanitizeErrorMessage,
} from '@/lib/post-status';
import {
  WORKSPACE_TIMEZONE,
  formatDateInTimeZone,
  formatTimeInTimeZone,
  getTimezoneLabel,
} from '@/lib/timezone';
import {
  CheckCircle2,
  Check,
  ExternalLink,
  Copy,
  Calendar,
  AlertTriangle,
  AlertCircle,
  RotateCw,
  Search,
  Filter,
  FileText,
  Play,
  X,
  ShieldCheck,
  Clock,
} from 'lucide-react';

interface PublishedPostItem {
  id: string;
  masterCaption: string;
  publishedAt: string | null;
  createdAt?: string | null;
  scheduledFor?: string | null;
  timezone?: string | null;
  status: string;
  mediaAsset?: {
    url: string;
    thumbnailUrl?: string;
    mimeType?: string;
  } | null;
  platformPosts: Array<{
    id: string;
    platform: string;
    status: string;
    customCaption?: string | null;
    hashtags?: string | null;
    externalPostUrl?: string | null;
    errorMessage?: string | null;
    socialAccount?: {
      name: string;
      username: string;
    };
  }>;
}

export default function PublishedPostsPage() {
  const router = useRouter();
  const [posts, setPosts] = useState<PublishedPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterPlatform, setFilterPlatform] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewPost, setPreviewPost] = useState<PublishedPostItem | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewPost(null);
      }
    };
    if (previewPost) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewPost]);

  useEffect(() => {
    async function loadPublished() {
      try {
        setLoading(true);
        const res = await fetch('/api/posts?status=HISTORY');
        if (res.ok) {
          const data = await res.json();
          setPosts(data.posts || []);
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    }
    loadPublished();
  }, []);

  const [refreshingPostId, setRefreshingPostId] = useState<string | null>(null);

  const handleRefreshPostStatus = async (postId: string) => {
    try {
      setRefreshingPostId(postId);
      const res = await fetch(`/api/posts/${postId}/refresh-status`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.post) {
          setPosts((prev) =>
            prev.map((p) => (p.id === data.post.id ? data.post : p))
          );
          try {
            router.refresh();
          } catch {
            // non-blocking
          }
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setRefreshingPostId(null);
    }
  };

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyCaption = (text: string, id: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const getPlatformName = (platform: string) => {
    const p = platform.toUpperCase();
    if (p === 'YOUTUBE') return 'YouTube';
    if (p === 'FACEBOOK') return 'Facebook';
    if (p === 'INSTAGRAM') return 'Instagram';
    if (p === 'TIKTOK') return 'TikTok';
    if (p === 'LINKEDIN') return 'LinkedIn';
    if (p === 'X') return 'X';
    return platform;
  };

  const filteredPosts = useMemo(() => {
    return posts
      .filter((post) => {
        // Status filter
        if (filterStatus !== 'ALL') {
          const matchesGlobal = post.status.toUpperCase() === filterStatus;
          const matchesPlatform = post.platformPosts.some(
            (p) => p.status.toUpperCase() === filterStatus
          );
          if (!matchesGlobal && !matchesPlatform) return false;
        }

        // Platform filter
        if (filterPlatform !== 'ALL') {
          const hasPlatform = post.platformPosts.some(
            (p) => p.platform.toUpperCase() === filterPlatform
          );
          if (!hasPlatform) return false;
        }

        // Search filter
        if (
          searchQuery &&
          !post.masterCaption.toLowerCase().includes(searchQuery.toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const timeA =
          (a.publishedAt ? new Date(a.publishedAt).getTime() : 0) ||
          (a.createdAt ? new Date(a.createdAt).getTime() : 0);
        const timeB =
          (b.publishedAt ? new Date(b.publishedAt).getTime() : 0) ||
          (b.createdAt ? new Date(b.createdAt).getTime() : 0);
        return timeB - timeA;
      });
  }, [posts, filterStatus, filterPlatform, searchQuery]);

  return (
    <AppLayout title="Published Posts History">
      <div className="max-w-[1440px] w-full mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Published History ({posts.length})
          </h1>
          <p className="text-sm md:text-base text-slate-500 mt-1.5">
            Live broadcasts, external URLs, and publishing audit trails across all connected channels. Timezone: <strong className="text-slate-700">{WORKSPACE_TIMEZONE} (PKT)</strong>.
          </p>
        </div>

        <Link
          href="/create-post"
          className="inline-flex items-center gap-2 self-start sm:self-auto px-5 py-2.5 rounded-2xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold shadow-lg shadow-orange-500/25 transition-all"
        >
          <span>Publish New Post</span>
        </Link>
      </div>

      {/* FILTER BAR */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 mb-6 grid grid-cols-1 md:grid-cols-4 gap-4 shadow-xs">
        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Search</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search published captions..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Publishing Status</label>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
          >
            <option value="ALL">All Statuses</option>
            <option value="PUBLISHED">Published (Live)</option>
            <option value="SIMULATED">Simulated (Guard Active)</option>
            <option value="INBOX_DRAFT">Creator Inbox Draft</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Platform</label>
          <select
            value={filterPlatform}
            onChange={(e) => setFilterPlatform(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
          >
            <option value="ALL">All Platforms</option>
            <option value="YOUTUBE">YouTube</option>
            <option value="INSTAGRAM">Instagram</option>
            <option value="FACEBOOK">Facebook</option>
            <option value="TIKTOK">TikTok</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="py-20 text-center">
          <div className="w-10 h-10 border-2 border-[#F16A21] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm text-slate-500 font-semibold">Loading published records...</p>
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="p-16 text-center bg-white border border-slate-200 rounded-3xl shadow-xs">
          <CheckCircle2 className="w-12 h-12 text-slate-400 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-slate-900">No published posts found</h3>
          <p className="text-sm text-slate-500 mt-1.5 max-w-md mx-auto">
            Once your scheduled or instant posts are broadcast to social platforms, they will appear here with live permalinks.
          </p>
          <Link
            href="/create-post"
            className="inline-flex items-center gap-2 mt-6 px-6 py-3 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold shadow-lg shadow-orange-500/25 transition-all"
          >
            <span>Publish New Post</span>
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredPosts.map((post) => {
            const displayTime = post.publishedAt || post.createdAt;
            const tz = post.timezone || WORKSPACE_TIMEZONE;
            const globalStatusConfig = getStatusColorClasses(post.status);

            return (
              <div
                key={post.id}
                className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs hover:border-slate-300 transition-all"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-5 mb-5">
                  <div className="flex items-start gap-5 overflow-hidden">
                    <MediaThumbnail
                      mediaAsset={post.mediaAsset || null}
                      className="w-20 h-20 rounded-2xl bg-slate-50 shrink-0 border border-slate-200 flex items-center justify-center shadow-xs cursor-pointer hover:border-slate-300"
                      iconClassName="w-8 h-8 text-slate-400"
                      onClick={() => {
                        if (post.mediaAsset?.url || post.mediaAsset?.thumbnailUrl) {
                          setPreviewPost(post);
                        }
                      }}
                    />

                    <div>
                      <p className="text-base md:text-lg font-bold text-slate-900 leading-relaxed whitespace-pre-wrap">
                        {post.masterCaption}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 mt-3 text-xs md:text-sm text-slate-500">
                        <span className="flex items-center gap-1.5 font-medium">
                          <Calendar className="w-4 h-4 text-[#F16A21]" />
                          {displayTime
                            ? `${formatDateInTimeZone(displayTime, tz)} at ${formatTimeInTimeZone(displayTime, tz)}`
                            : 'Recent'}
                        </span>
                        <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                          {getTimezoneLabel(tz)}
                        </span>
                        <span>•</span>
                        <span className={`px-2.5 py-0.5 rounded-md text-xs font-bold border ${globalStatusConfig.badge}`}>
                          {globalStatusConfig.label}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      onClick={() => handleRefreshPostStatus(post.id)}
                      disabled={refreshingPostId === post.id}
                      title="Refresh Live Status from Platform APIs"
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      <RotateCw className={`w-3.5 h-3.5 ${refreshingPostId === post.id ? 'animate-spin' : ''}`} />
                      <span>Check Status</span>
                    </button>
                    <Link
                      href={`/create-post?duplicate=${post.id}`}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-sm font-bold transition-colors"
                    >
                      <Copy className="w-4 h-4" />
                      <span>Duplicate</span>
                    </Link>
                  </div>
                </div>

                {/* Platform breakdown cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5 pt-4 border-t border-slate-200">
                  {post.platformPosts.map((p) => {
                    const pConfig = getStatusColorClasses(p.status);
                    const isPublished = p.status.toUpperCase() === 'PUBLISHED';
                    const isSimulated = p.status.toUpperCase() === 'SIMULATED';
                    const isInboxDraft = p.status.toUpperCase() === 'INBOX_DRAFT';
                    const isProcessing = p.status.toUpperCase() === 'PROCESSING';

                    return (
                      <div
                        key={p.id}
                        className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 overflow-hidden">
                            <PlatformIcon platform={p.platform} size={22} className="w-5.5 h-5.5 rounded-lg shrink-0" />
                            <div className="truncate">
                              <p className="text-sm font-bold text-slate-900 truncate">{getPlatformName(p.platform)}</p>
                              {p.socialAccount && (
                                <p className="text-xs text-slate-500 truncate">@{p.socialAccount.username || p.socialAccount.name}</p>
                              )}
                            </div>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-black shrink-0 border ${pConfig.badge}`}>
                            {pConfig.label}
                          </span>
                        </div>

                        {/* Status Description / Details */}
                        {isPublished ? (
                          <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-semibold bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>Live broadcast verified on {getPlatformName(p.platform)}</span>
                          </div>
                        ) : isSimulated ? (
                          <div className="text-xs text-blue-700 bg-blue-50 p-2.5 rounded-xl border border-blue-200">
                            <div className="flex items-center gap-1.5 font-bold mb-1">
                              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                              <span>Simulated Mode (Guard Protected)</span>
                            </div>
                            <p className="text-[11px] leading-relaxed text-blue-800">
                              {p.errorMessage ? sanitizeErrorMessage(p.errorMessage) : 'Live broadcast was safely blocked by POSTNEXA_SIMULATE_PUBLISH guard. No real post published.'}
                            </p>
                          </div>
                        ) : isInboxDraft ? (
                          <div className="text-xs text-orange-800 leading-relaxed bg-[#FFF4EE] p-2.5 rounded-xl border border-orange-200">
                            <p className="font-bold flex items-center gap-1.5 mb-1 text-[#F16A21]">
                              <Clock className="w-3.5 h-3.5" />
                              <span>Sent to Creator Mobile Inbox</span>
                            </p>
                            <p className="text-[11px] text-orange-700">
                              {p.errorMessage || 'Video transfer completed. Ready to publish in mobile app.'}
                            </p>
                          </div>
                        ) : isProcessing ? (
                          <div className="text-xs text-amber-700 leading-relaxed bg-amber-50 p-2.5 rounded-xl border border-amber-200">
                            <p className="font-bold">Currently processing on platform...</p>
                            {p.errorMessage && <p className="font-mono text-[11px] mt-1">{sanitizeErrorMessage(p.errorMessage)}</p>}
                          </div>
                        ) : (
                          <div className="text-xs text-red-700 leading-relaxed bg-red-50 p-2.5 rounded-xl border border-red-200">
                            <p className="font-bold flex items-center gap-1 mb-1 text-red-800">
                              <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                              <span>Publishing Failed</span>
                            </p>
                            <p className="font-mono text-[11px] break-words">
                              {sanitizeErrorMessage(p.errorMessage) || 'Platform API rejected the upload request.'}
                            </p>
                          </div>
                        )}

                        {/* TikTok Caption Copy Box */}
                        {p.platform === 'TIKTOK' && (isInboxDraft || isProcessing) && (
                          <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                Caption & Hashtags:
                              </span>
                              <button
                                onClick={() =>
                                  handleCopyCaption(
                                    `${p.customCaption || post.masterCaption || ''} ${p.hashtags || ''}`.trim(),
                                    p.id
                                  )
                                }
                                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200 text-xs font-bold transition-all"
                              >
                                {copiedId === p.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="text-emerald-700">Copied!</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy Caption</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-xs text-slate-700 bg-slate-50 p-2 rounded-lg font-mono line-clamp-2 border border-slate-200">
                              {`${p.customCaption || post.masterCaption || ''} ${p.hashtags || ''}`.trim() || 'No caption set'}
                            </p>
                            <p className="text-[11px] text-slate-500 leading-relaxed italic">
                              💡 <strong className="text-slate-700">TikTok Note:</strong> Creator Inbox transfers video files to your mobile app. TikTok's Creator Inbox API does not pre-fill captions automatically. Copy caption above & paste into TikTok before sharing.
                            </p>
                          </div>
                        )}

                        {/* External Post URL Link Button */}
                        {p.externalPostUrl && (
                          <a
                            href={p.externalPostUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 px-3 py-2 rounded-xl bg-[#FFF4EE] hover:bg-orange-100 text-[#F16A21] text-xs font-bold inline-flex items-center gap-1.5 transition-colors border border-orange-200 self-start"
                          >
                            <span>View on {getPlatformName(p.platform)}</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>

      {/* Video & Media Playable Preview Modal */}
      {previewPost && previewPost.mediaAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/75 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setPreviewPost(null)}
        >
          <div
            className="relative w-full max-w-3xl bg-slate-900 border border-slate-700/80 rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/90">
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="w-8 h-8 rounded-lg bg-[#F16A21]/15 border border-[#F16A21]/30 flex items-center justify-center text-[#F16A21] shrink-0">
                  {isVideoMedia(previewPost.mediaAsset) ? (
                    <Play className="w-4 h-4 fill-[#F16A21]" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                </div>
                <div className="truncate">
                  <h3 className="text-sm font-bold text-white truncate">
                    {isVideoMedia(previewPost.mediaAsset) ? 'Video Preview' : 'Media Preview'}
                  </h3>
                  <p className="text-xs text-slate-400 truncate">
                    {previewPost.masterCaption || 'Published Media'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPost(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 transition-colors"
                title="Close preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Media Content */}
            <div className="p-4 md:p-6 flex items-center justify-center bg-black/70 overflow-hidden">
              {isVideoMedia(previewPost.mediaAsset) ? (
                <video
                  src={previewPost.mediaAsset.url || undefined}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[65vh] w-auto max-w-full rounded-xl shadow-lg bg-black"
                >
                  Your browser does not support the video tag.
                </video>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewPost.mediaAsset.thumbnailUrl || previewPost.mediaAsset.url}
                  alt=""
                  className="max-h-[65vh] w-auto max-w-full object-contain rounded-xl shadow-lg"
                />
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-slate-900/95 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono">
                {previewPost.mediaAsset.mimeType || (isVideoMedia(previewPost.mediaAsset) ? 'video/mp4' : 'image/jpeg')}
              </span>
              {previewPost.mediaAsset.url && (
                <a
                  href={previewPost.mediaAsset.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#F16A21] hover:underline flex items-center gap-1 font-semibold"
                >
                  <span>Open raw media</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
