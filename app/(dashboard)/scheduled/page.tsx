'use client';

import React, { useEffect, useRef, useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import { MediaThumbnail } from '@/components/ui/MediaThumbnail';
import {
  isPostOverdue,
  getStatusColorClasses,
  sanitizeErrorMessage,
} from '@/lib/post-status';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Info,
  Play,
  Pencil,
  Plus,
  Send,
  Trash2,
  X,
  XCircle,
  MoreVertical,
  Search,
  Filter,
  ShieldCheck,
  Radio,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import {
  TIMEZONE_OPTIONS,
  WORKSPACE_TIMEZONE,
  formatDateInTimeZone,
  formatTimeInTimeZone,
  formatTimeInputInTimeZone,
  getDateKeyInTimeZone,
  getTimezoneLabel,
  getTodayDateKey,
  zonedDateTimeToUtcIso,
} from '@/lib/timezone';

interface ScheduledPostItem {
  id: string;
  masterCaption: string;
  scheduledFor: string | null;
  timezone: string | null;
  status: string;
  mediaAssetId?: string | null;
  mediaAsset?: {
    id: string;
    url: string;
    thumbnailUrl?: string;
    mimeType?: string;
    filename?: string;
  } | null;
  platformPosts: Array<{
    id: string;
    socialAccountId: string;
    platform: string;
    status: string;
    customCaption?: string | null;
    externalPostId?: string | null;
    externalPostUrl?: string | null;
    errorMessage?: string | null;
    socialAccount?: {
      id: string;
      platform: string;
      name: string;
      username: string;
      profileImageUrl: string | null;
      isMock: boolean;
    };
  }>;
}

interface QueueStatusData {
  scheduler: {
    mode: string;
    cronTriggerStatus: string;
    cronTriggerLabel: string;
    lastHeartbeatAt?: string | null;
    overduePolicyWindowMinutes: number;
    overduePolicyActive: boolean;
    timezone: string;
  };
  queue: {
    totalScheduled: number;
    overdueCount: number;
    upcomingCount: number;
    processingCount: number;
  };
  verifiedLiveBroadcast: {
    postId: string;
    platform: string;
    url: string;
    publishedAt: string | null;
  } | null;
}

export default function ScheduledPostsPage() {
  const router = useRouter();
  const [posts, setPosts] = useState<ScheduledPostItem[]>([]);
  const [queueStatus, setQueueStatus] = useState<QueueStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // Filtering
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 20;

  // Actions
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'warning' | 'info' | 'error';
    message: string;
  } | null>(null);
  
  // Reschedule Modal
  const [reschedulePostId, setReschedulePostId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [newTimezone, setNewTimezone] = useState(WORKSPACE_TIMEZONE);
  const [rescheduleError, setRescheduleError] = useState('');

  useEffect(() => {
    fetchPosts();
    fetchQueueStatus();
  }, []);

  const fetchQueueStatus = async () => {
    try {
      const res = await fetch('/api/queue/status');
      if (res.ok) {
        const data = await res.json();
        setQueueStatus(data);
      }
    } catch {
      // Non-blocking fallback
    }
  };

  const fetchPosts = async () => {
    try {
      setLoading(true);
      setError('');
      // Fetch up to 200 posts to allow rich frontend filtering
      const res = await fetch('/api/posts?status=SCHEDULED&limit=200');
      if (res.ok) {
        const data = await res.json();
        setPosts(data.posts || []);
      } else {
        const errorData = await res.json().catch(() => null);
        throw new Error(errorData?.error || `Failed to fetch posts (HTTP ${res.status})`);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch posts');
    } finally {
      setLoading(false);
    }
  };

  const getPostTimezone = (post: ScheduledPostItem) => {
    return post.timezone || WORKSPACE_TIMEZONE;
  };

  const getPostCalendarDate = (post: ScheduledPostItem) => {
    if (!post.scheduledFor) return getTodayDateKey(getPostTimezone(post));
    return getDateKeyInTimeZone(post.scheduledFor, getPostTimezone(post));
  };

  const overdueCount = useMemo(() => {
    return posts.filter(
      (p) =>
        isPostOverdue(p.scheduledFor, 30) &&
        (p.status.toUpperCase() === 'SCHEDULED' || p.status.toUpperCase() === 'QUEUED')
    ).length;
  }, [posts]);

  const effectiveOverdueCount = queueStatus?.queue ? queueStatus.queue.overdueCount : overdueCount;

  // Filtered and Sorted Posts
  const filteredPosts = useMemo(() => {
    return posts.filter((post) => {
      const isOverdue =
        isPostOverdue(post.scheduledFor, 30) &&
        (post.status.toUpperCase() === 'SCHEDULED' || post.status.toUpperCase() === 'QUEUED');

      // 1. Status Filter
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'OVERDUE') {
          if (!isOverdue) return false;
        } else {
          const hasMatchingStatus =
            post.status.toUpperCase() === statusFilter ||
            post.platformPosts.some((p) => p.status.toUpperCase() === statusFilter);
          if (!hasMatchingStatus) return false;
        }
      }
      
      // 2. Platform Filter
      if (platformFilter !== 'ALL') {
        const hasPlatform = post.platformPosts.some((p) => p.platform.toUpperCase() === platformFilter);
        if (!hasPlatform) return false;
      }

      // 3. Account Filter
      if (accountFilter !== 'ALL') {
        const hasAccount = post.platformPosts.some((p) => p.socialAccountId === accountFilter);
        if (!hasAccount) return false;
      }

      // 4. Date Filter
      if (dateFilter) {
        if (getPostCalendarDate(post) !== dateFilter) return false;
      }

      // 5. Search Query (Caption or filename)
      if (searchQuery) {
        const sq = searchQuery.toLowerCase();
        const matchCaption = post.masterCaption?.toLowerCase().includes(sq);
        const matchFile = post.mediaAsset?.filename?.toLowerCase().includes(sq);
        if (!matchCaption && !matchFile) return false;
      }

      return true;
    }).sort((a, b) => {
      // Ascending by date
      if (!a.scheduledFor) return 1;
      if (!b.scheduledFor) return -1;
      return new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime();
    });
  }, [posts, statusFilter, platformFilter, accountFilter, dateFilter, searchQuery]);

  const paginatedPosts = filteredPosts.slice(0, currentPage * itemsPerPage);

  const uniqueAccounts = useMemo(() => {
    const accs = new Map();
    posts.forEach((post) => {
      post.platformPosts.forEach((pp) => {
        if (pp.socialAccount) accs.set(pp.socialAccount.id, pp.socialAccount);
      });
    });
    return Array.from(accs.values());
  }, [posts]);

  // Actions
  const handlePublishNow = async (id: string) => {
    if (!confirm('Are you sure you want to publish this post immediately?')) return;
    try {
      setActionLoadingId(id);
      const res = await fetch(`/api/posts/${id}/publish`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to publish');
      }
      await fetchPosts();
      await fetchQueueStatus();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCancel = async (id: string) => {
    if (!confirm('Are you sure you want to cancel this scheduled post?')) return;
    try {
      setActionLoadingId(id);
      const res = await fetch(`/api/posts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'CANCELLED' }),
      });
      if (!res.ok) throw new Error('Failed to cancel');
      await fetchPosts();
      await fetchQueueStatus();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to permanently delete this scheduled post?')) return;
    try {
      setActionLoadingId(id);
      const res = await fetch(`/api/posts/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete');

      // Distinct feedback for R2 media cleanup vs shared media preservation vs failure
      if (data.mediaCleanup?.action === 'DELETED') {
        setActionFeedback({
          type: 'success',
          message: 'Scheduled post and its exclusive video were permanently deleted from Cloudflare R2.',
        });
      } else if (data.mediaCleanup?.action === 'SKIPPED') {
        setActionFeedback({
          type: 'info',
          message: `Scheduled post deleted. ${data.mediaCleanup.reason || 'Associated video was preserved because it is shared with other content.'}`,
        });
      } else if (data.mediaCleanup?.action === 'FAILED') {
        setActionFeedback({
          type: 'warning',
          message: `Scheduled post deleted, but Cloudflare R2 video deletion encountered an issue: ${data.mediaCleanup.reason || 'Deletion failed'}. Queued for automatic retry.`,
        });
      } else {
        setActionFeedback({
          type: 'success',
          message: 'Scheduled post was permanently deleted.',
        });
      }

      await fetchPosts();
      await fetchQueueStatus();
    } catch (e: any) {
      setActionFeedback({
        type: 'error',
        message: e.message || 'Failed to delete scheduled post',
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleDuplicate = async (post: ScheduledPostItem) => {
    try {
      setActionLoadingId(post.id);
      const res = await fetch('/api/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          masterCaption: post.masterCaption,
          mediaAssetId: post.mediaAsset?.id || post.mediaAssetId || null,
          publishNow: false,
          status: 'DRAFT',
          timezone: getPostTimezone(post),
          platformSettings: post.platformPosts.map((platformPost) => ({
            socialAccountId: platformPost.socialAccountId,
            platform: platformPost.platform,
            customCaption: platformPost.customCaption || post.masterCaption,
            status: 'DRAFT',
          })),
        }),
      });

      if (!res.ok) throw new Error('Failed to duplicate post');
      const data = await res.json();
      router.push(`/create-post?id=${data.post.id}`);
    } catch (e: any) {
      alert(e.message);
      setActionLoadingId(null);
    }
  };

  const openRescheduleModal = (post: ScheduledPostItem) => {
    setReschedulePostId(post.id);
    const tz = getPostTimezone(post);
    setNewTimezone(tz);
    if (post.scheduledFor) {
      setNewDate(getDateKeyInTimeZone(post.scheduledFor, tz));
      setNewTime(formatTimeInputInTimeZone(post.scheduledFor, tz));
    } else {
      setNewDate(getTodayDateKey(tz));
      setNewTime('12:00');
    }
  };

  const handleRescheduleSubmit = async () => {
    if (!newDate || !newTime || !newTimezone) {
      setRescheduleError('Please select date, time, and timezone');
      return;
    }

    try {
      setActionLoadingId(reschedulePostId);
      const utcIso = zonedDateTimeToUtcIso(newDate, newTime, newTimezone);
      
      const res = await fetch(`/api/posts/${reschedulePostId}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheduledFor: utcIso,
          timezone: newTimezone,
        }),
      });

      if (!res.ok) throw new Error('Failed to reschedule');
      
      setReschedulePostId(null);
      await fetchPosts();
      await fetchQueueStatus();
    } catch (err: any) {
      setRescheduleError(err.message || 'Failed to reschedule');
    } finally {
      setActionLoadingId(null);
    }
  };

  const renderStatusBadge = (status: string, isOverdue = false) => {
    const config = getStatusColorClasses(status, isOverdue);
    return (
      <span className={`px-2.5 py-1 text-[10px] uppercase font-bold tracking-wider rounded-lg border ${config.badge}`}>
        {config.label}
      </span>
    );
  };

  return (
    <AppLayout title="Scheduled Posts">
      <div className="max-w-[1440px] w-full mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-3">
            <Clock className="w-8 h-8 text-[#F16A21]" />
            <span>Scheduled Posts ({filteredPosts.length})</span>
          </h1>
          <p className="text-slate-500 mt-2 text-sm md:text-base">
            Manage your upcoming scheduled content across all connected channels. Timezone: <strong className="text-slate-700">{WORKSPACE_TIMEZONE} (PKT)</strong>.
          </p>
        </div>
        <Link
          href="/create-post"
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[#F16A21] hover:bg-[#D95610] text-white font-bold transition-all shadow-lg shadow-orange-500/25"
        >
          <Plus className="w-5 h-5" />
          <span>Create Post</span>
        </Link>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p className="font-semibold">{error}</p>
        </div>
      )}

      {actionFeedback && (
        <div
          className={`mb-6 p-4 rounded-2xl border flex items-center justify-between gap-3 shadow-xs ${
            actionFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : actionFeedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : actionFeedback.type === 'info'
              ? 'bg-blue-50 border-blue-200 text-blue-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-3">
            {actionFeedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
            ) : actionFeedback.type === 'warning' ? (
              <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />
            ) : actionFeedback.type === 'info' ? (
              <Info className="w-5 h-5 shrink-0 text-blue-600" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0 text-red-600" />
            )}
            <p className="font-semibold text-sm">{actionFeedback.message}</p>
          </div>
          <button
            onClick={() => setActionFeedback(null)}
            className="p-1.5 hover:bg-black/5 rounded-xl text-slate-500 hover:text-slate-800 transition"
            title="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* DYNAMIC SCHEDULER HEALTH & READINESS MONITOR */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#F16A21] shrink-0">
            <Radio className="w-5 h-5 text-[#F16A21]" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Automated Publisher</p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {queueStatus?.scheduler?.cronTriggerLabel || 'Checking Scheduler...'}
            </p>
            <div className="flex items-center gap-1.5 mt-0.5">
              {queueStatus?.scheduler?.cronTriggerStatus === 'ACTIVE' ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 animate-pulse" />
                  <span className="text-xs text-emerald-700 font-semibold">Cron Trigger: Active</span>
                </>
              ) : queueStatus?.scheduler?.cronTriggerStatus === 'DISABLED' ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                  <span className="text-xs text-amber-700 font-semibold">Cron Trigger: OFF</span>
                </>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                  <span className="text-xs text-slate-600 font-semibold">Cron Trigger: UNKNOWN</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Safety Policy</p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {queueStatus?.scheduler?.overduePolicyWindowMinutes || 30}-Minute Window
            </p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-xs text-emerald-700 font-semibold">Active & Enforced</span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Queue Breakdown</p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {queueStatus?.queue ? `${queueStatus.queue.upcomingCount} Upcoming` : `${Math.max(0, posts.length - overdueCount)} Upcoming`}
            </p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
              <span className="text-xs text-blue-700 font-semibold">
                {effectiveOverdueCount > 0 ? `${effectiveOverdueCount} Overdue (Held)` : '0 Overdue'}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-600 shrink-0">
            <CheckCircle2 className="w-5 h-5 text-purple-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Recent Live Broadcast</p>
            {queueStatus?.verifiedLiveBroadcast ? (
              <>
                <p className="text-sm font-bold text-slate-900 truncate">
                  {queueStatus.verifiedLiveBroadcast.platform} Verified
                </p>
                <a 
                  href={queueStatus.verifiedLiveBroadcast.url} 
                  target="_blank" 
                  rel="noreferrer" 
                  className="text-xs text-purple-700 font-semibold hover:underline flex items-center gap-1 mt-0.5 truncate"
                >
                  <span>View on {queueStatus.verifiedLiveBroadcast.platform}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-slate-900 truncate">No Live Broadcast</p>
                <span className="text-xs text-slate-500 font-semibold">Awaiting first live post</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* OVERDUE POSTS ALERT BANNER */}
      {effectiveOverdueCount > 0 && (
        <div className="mb-6 p-4 md:p-5 rounded-2xl bg-amber-50/90 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm md:text-base font-bold text-amber-900">
                {overdueCount} Overdue Post{overdueCount > 1 ? 's' : ''} Safely Held
              </h3>
              <p className="text-xs md:text-sm text-amber-800 mt-1 leading-relaxed">
                These posts were scheduled over 30 minutes ago and are safely protected from automated background publishing to prevent burst spam. You can reschedule them to an upcoming date or publish them immediately.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setStatusFilter(statusFilter === 'OVERDUE' ? 'ALL' : 'OVERDUE')}
              className={`px-4 py-2 text-xs font-bold rounded-xl border transition-colors ${
                statusFilter === 'OVERDUE'
                  ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                  : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
              }`}
            >
              {statusFilter === 'OVERDUE' ? 'Show All Posts' : `Filter Overdue (${overdueCount})`}
            </button>
          </div>
        </div>
      )}

      {/* FILTERS */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 mb-6 grid grid-cols-1 md:grid-cols-5 gap-4 shadow-xs">
        <div className="md:col-span-1">
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Search</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input 
              type="text" 
              placeholder="Caption or filename" 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
            />
          </div>
        </div>
        
        <div>
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Status</label>
          <select 
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
          >
            <option value="ALL">All Statuses</option>
            <option value="SCHEDULED">Scheduled</option>
            {overdueCount > 0 && <option value="OVERDUE">⚠️ Overdue ({overdueCount})</option>}
            <option value="PROCESSING">Processing</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Platform</label>
          <select 
            value={platformFilter}
            onChange={e => setPlatformFilter(e.target.value)}
            className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
          >
            <option value="ALL">All Platforms</option>
            <option value="INSTAGRAM">Instagram</option>
            <option value="FACEBOOK">Facebook</option>
            <option value="TIKTOK">TikTok</option>
            <option value="YOUTUBE">YouTube</option>
            <option value="X">X (Twitter)</option>
            <option value="LINKEDIN">LinkedIn</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Account</label>
          <select 
            value={accountFilter}
            onChange={e => setAccountFilter(e.target.value)}
            className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
          >
            <option value="ALL">All Accounts</option>
            {uniqueAccounts.map(acc => (
              <option key={acc.id} value={acc.id}>{acc.username || acc.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Date</label>
          <input 
            type="date" 
            value={dateFilter}
            onChange={e => setDateFilter(e.target.value)}
            className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 rounded-full border-2 border-[#F16A21] border-t-transparent animate-spin" />
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-64 text-center bg-white border border-slate-200 rounded-3xl shadow-xs">
          <Clock className="w-12 h-12 text-slate-400 mb-4" />
          <h3 className="text-xl font-bold text-slate-900 mb-2">No scheduled posts found</h3>
          <p className="text-slate-500 max-w-sm">
            Adjust your filters or schedule a new post.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {paginatedPosts.map((post) => {
            const tz = getPostTimezone(post);
            const isOverdue =
              isPostOverdue(post.scheduledFor, 30) &&
              (post.status.toUpperCase() === 'SCHEDULED' || post.status.toUpperCase() === 'QUEUED');
            
            const disabled = actionLoadingId === post.id;

            return (
              <div
                key={post.id}
                className={`group flex flex-col lg:flex-row bg-white border rounded-2xl p-4 gap-4 transition-all shadow-xs ${
                  isOverdue ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200/90 hover:border-slate-300'
                }`}
              >
                {/* LEFT: THUMBNAIL & ACCOUNTS */}
                <div className="flex flex-row lg:flex-col items-center lg:items-start gap-4 shrink-0 lg:w-52">
                  <MediaThumbnail 
                    mediaAsset={post.mediaAsset || null} 
                    className="relative w-20 h-20 lg:w-full lg:h-32 rounded-xl shrink-0 border border-slate-200 bg-slate-50" 
                    iconClassName="w-8 h-8 opacity-50 text-slate-400"
                  />
                  
                  <div className="flex flex-col gap-1.5 w-full">
                    {post.platformPosts.map((pp) => {
                      const isPpOverdue = isOverdue && (pp.status.toUpperCase() === 'SCHEDULED' || pp.status.toUpperCase() === 'QUEUED');
                      const ppColor = getStatusColorClasses(pp.status, isPpOverdue);
                      return (
                        <div key={pp.id} className="flex items-center justify-between gap-1.5 bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg" title={pp.socialAccount?.name}>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <PlatformIcon platform={pp.platform} size={14} className="rounded-sm shrink-0" />
                            <span className="text-[10px] text-slate-700 font-bold truncate max-w-[85px]">
                              {pp.socialAccount?.username || pp.socialAccount?.name || pp.platform}
                            </span>
                          </div>
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${ppColor.badge} shrink-0`}>
                            {ppColor.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* CENTER: DETAILS */}
                <div className="flex-1 min-w-0 flex flex-col py-1">
                  <div className="flex items-start justify-between gap-4 mb-2">
                    <p className="text-sm font-semibold text-slate-800 line-clamp-3 leading-relaxed whitespace-pre-wrap">
                      {post.masterCaption || <span className="text-slate-400 italic">No caption</span>}
                    </p>
                  </div>
                  
                  {post.mediaAsset?.filename && (
                    <div className="text-xs text-slate-500 font-medium mb-3 truncate">
                      File: {post.mediaAsset.filename}
                    </div>
                  )}

                  {/* PLATFORM SPECIFIC ERRORS (SANITIZED) */}
                  {post.platformPosts.some((pp) => pp.errorMessage) && (
                    <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                      <p className="font-bold flex items-center gap-1.5 mb-1.5 text-red-800">
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                        <span>Platform API Publishing Notice</span>
                      </p>
                      <div className="space-y-1">
                        {post.platformPosts
                          .filter((pp) => pp.errorMessage)
                          .map((pp) => (
                            <p key={pp.id} className="font-mono text-[11px] text-red-700 break-words">
                              <span className="font-bold">{pp.platform}:</span> {sanitizeErrorMessage(pp.errorMessage)}
                            </p>
                          ))}
                      </div>
                    </div>
                  )}

                  {/* EXTERNAL POST LINKS */}
                  {post.platformPosts.some((pp) => pp.externalPostUrl) && (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {post.platformPosts
                        .filter((pp) => pp.externalPostUrl)
                        .map((pp) => (
                          <a
                            key={pp.id}
                            href={pp.externalPostUrl!}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200 text-xs font-bold transition-colors"
                          >
                            <span>View on {pp.platform}</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        ))}
                    </div>
                  )}

                  <div className="mt-auto flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-slate-400" />
                      <span className="text-sm font-bold text-slate-900">
                        {post.scheduledFor ? formatDateInTimeZone(post.scheduledFor, tz) : 'Unscheduled'}
                      </span>
                    </div>
                    
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-slate-400" />
                      <span className="text-sm font-bold text-slate-900">
                        {post.scheduledFor ? formatTimeInTimeZone(post.scheduledFor, tz) : '--:--'}
                      </span>
                      <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md" title={`Timezone: ${tz}`}>
                        {getTimezoneLabel(tz)}
                      </span>
                      {isOverdue && (
                        <span className="text-xs font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-amber-700" />
                          Held by Overdue Policy (30m+)
                        </span>
                      )}
                    </div>

                    <div className="ml-auto">
                      {renderStatusBadge(post.status, isOverdue)}
                    </div>
                  </div>
                </div>

                {/* RIGHT: ACTIONS */}
                <div className="flex flex-row lg:flex-col items-center lg:items-end justify-end gap-2 lg:w-36 shrink-0 border-t lg:border-t-0 border-slate-200 pt-4 lg:pt-0">
                  <button
                    onClick={() => openRescheduleModal(post)}
                    disabled={disabled}
                    className={`w-full inline-flex justify-center items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors disabled:opacity-50 ${
                      isOverdue 
                        ? 'bg-[#F16A21] hover:bg-[#D95610] text-white shadow-xs' 
                        : 'bg-[#FFF4EE] hover:bg-orange-100 text-[#F16A21] border border-orange-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{isOverdue ? 'Reschedule Post' : 'Reschedule'}</span>
                  </button>

                  <Link
                    href={`/create-post?id=${post.id}`}
                    className="w-full inline-flex justify-center items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </Link>

                  <div className="relative group/menu flex-1 lg:flex-none w-full flex justify-center">
                    <button className="w-full lg:w-auto inline-flex justify-center items-center px-3 py-2 rounded-xl hover:bg-slate-100 text-slate-500 transition-colors">
                      <MoreVertical className="w-4 h-4" />
                    </button>
                    
                    <div className="absolute right-0 lg:right-0 bottom-full lg:bottom-auto lg:top-full mt-2 w-48 bg-white border border-slate-200 rounded-xl shadow-xl opacity-0 invisible group-hover/menu:opacity-100 group-hover/menu:visible transition-all z-10 py-1">
                      <button
                        onClick={() => router.push(`/calendar?date=${getPostCalendarDate(post)}`)}
                        className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        View in Calendar
                      </button>
                      <button
                        onClick={() => handleDuplicate(post)}
                        disabled={disabled}
                        className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Duplicate
                      </button>
                      <button
                        onClick={() => handlePublishNow(post.id)}
                        disabled={disabled}
                        className="w-full text-left px-4 py-2 text-xs font-semibold text-emerald-600 hover:bg-emerald-50"
                      >
                        Publish Now
                      </button>
                      <hr className="border-slate-100 my-1" />
                      <button
                        onClick={() => handleCancel(post.id)}
                        disabled={disabled}
                        className="w-full text-left px-4 py-2 text-xs font-semibold text-amber-600 hover:bg-amber-50"
                      >
                        Cancel Post
                      </button>
                      <button
                        onClick={() => handleDelete(post.id)}
                        disabled={disabled}
                        className="w-full text-left px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        Delete Permanently
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          
          {filteredPosts.length > paginatedPosts.length && (
            <button 
              onClick={() => setCurrentPage(p => p + 1)}
              className="mt-4 w-full py-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-bold text-slate-700 transition-colors shadow-xs"
            >
              Load More
            </button>
          )}
        </div>
      )}

      {reschedulePostId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-3xl p-8 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-6">
              <div className="flex items-center gap-3">
                <Clock className="w-5 h-5 text-[#F16A21]" />
                <h4 className="text-base md:text-lg font-bold text-slate-900">Reschedule Content</h4>
              </div>
              <button
                onClick={() => {
                  setReschedulePostId(null);
                  setRescheduleError('');
                }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {rescheduleError && (
              <div className="mb-5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{rescheduleError}</span>
              </div>
            )}

            <div className="space-y-5 mb-8">
              <div>
                <label className="block text-xs md:text-sm font-bold text-slate-700 mb-2">
                  Publish Date
                </label>
                <input
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                />
              </div>
              <div>
                <label className="block text-xs md:text-sm font-bold text-slate-700 mb-2">
                  Publish Time
                </label>
                <input
                  type="time"
                  required
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                />
              </div>
              <div>
                <label className="block text-xs md:text-sm font-bold text-slate-700 mb-2">
                  Timezone
                </label>
                <select
                  value={newTimezone}
                  onChange={(e) => setNewTimezone(e.target.value)}
                  className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                >
                  {TIMEZONE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3.5">
              <button
                onClick={() => {
                  setReschedulePostId(null);
                  setRescheduleError('');
                }}
                className="px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={handleRescheduleSubmit}
                disabled={actionLoadingId === reschedulePostId}
                className="px-5 py-2.5 text-sm font-bold text-white bg-[#F16A21] hover:bg-[#D95610] rounded-xl shadow-xs disabled:opacity-50"
              >
                Save New Time
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </AppLayout>
  );
}
