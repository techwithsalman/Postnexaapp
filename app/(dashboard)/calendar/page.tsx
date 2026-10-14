'use client';

import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import { MediaThumbnail } from '@/components/ui/MediaThumbnail';
import { getStatusColorClasses } from '@/lib/post-status';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  X,
  Play,
  FileText,
  AlertCircle
} from 'lucide-react';
import {
  WORKSPACE_TIMEZONE,
  createDateFromDateKey,
  formatDateInTimeZone,
  formatTimeInTimeZone,
  getDateKeyInTimeZone,
  getTimezoneLabel,
  getTodayDateKey,
  isValidDateKey,
} from '@/lib/timezone';

interface PostItem {
  id: string;
  masterCaption: string;
  status: string;
  scheduledFor: string | null;
  timezone: string | null;
  mediaAsset?: {
    id: string;
    url: string;
    thumbnailUrl?: string;
    mimeType?: string;
    filename?: string;
  } | null;
  platformPosts: Array<{
    id: string;
    platform: string;
    status: string;
    errorMessage?: string | null;
    socialAccountId?: string;
    socialAccount?: {
      id: string;
      platform: string;
      name: string;
      username: string;
      profileImageUrl: string | null;
    };
  }>;
}

const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export default function CalendarPage() {
  const router = useRouter();
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Month navigation
  const [currentDate, setCurrentDate] = useState<Date>(() => {
    return createDateFromDateKey(getTodayDateKey(WORKSPACE_TIMEZONE));
  });

  const [viewMode, setViewMode] = useState<'MONTH' | 'WEEK' | 'DAY'>('MONTH');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(getTodayDateKey(WORKSPACE_TIMEZONE));

  const [selectedPost, setSelectedPost] = useState<PostItem | null>(null);
  
  // Filters
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [accountFilter, setAccountFilter] = useState('ALL');

  const isFetchingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchCalendarPosts = useCallback(async (isInitial = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    try {
      if (isInitial) {
        setLoading(true);
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const res = await fetch(`/api/posts?limit=300&_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
        signal: controller.signal,
      });

      if (res.ok) {
        const data = await res.json();
        const freshPosts: PostItem[] = data.posts || [];
        setPosts(freshPosts);

        // Update the post details modal automatically if it is currently open
        setSelectedPost((prev) => {
          if (!prev) return null;
          const updated = freshPosts.find((p) => p.id === prev.id);
          return updated || prev;
        });
      }
    } catch (error: any) {
      if (error?.name !== 'AbortError') {
        console.error('[Calendar Refresh] Error fetching fresh posts:', error);
      }
    } finally {
      isFetchingRef.current = false;
      if (isInitial) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    // Initial fetch on mount
    fetchCalendarPosts(true);

    // Refresh calendar post statuses every 15 seconds while page is open
    const intervalId = setInterval(() => {
      fetchCalendarPosts(false);
    }, 15000);

    return () => {
      clearInterval(intervalId);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchCalendarPosts]);

  const getPostTimezone = (post: PostItem) => post.timezone || WORKSPACE_TIMEZONE;

  const getPostCalendarDate = (post: PostItem) => {
    if (!post.scheduledFor) return getTodayDateKey(getPostTimezone(post));
    return getDateKeyInTimeZone(post.scheduledFor, getPostTimezone(post));
  };
  
  // Unique Accounts for filter
  const uniqueAccounts = useMemo(() => {
    const accs = new Map();
    posts.forEach(post => {
      post.platformPosts.forEach(pp => {
        if (pp.socialAccount) accs.set(pp.socialAccount.id, pp.socialAccount);
      });
    });
    return Array.from(accs.values());
  }, [posts]);

  // Filter posts
  const filteredPosts = useMemo(() => {
    return posts.filter(post => {
      // 1. Status Filter
      if (statusFilter !== 'ALL') {
        const hasMatchingStatus = post.status.toUpperCase() === statusFilter || 
                                  post.platformPosts.some(p => p.status.toUpperCase() === statusFilter);
        if (!hasMatchingStatus) return false;
      }
      
      // 2. Platform Filter
      if (platformFilter !== 'ALL') {
        const hasPlatform = post.platformPosts.some(p => p.platform.toUpperCase() === platformFilter);
        if (!hasPlatform) return false;
      }

      // 3. Account Filter
      if (accountFilter !== 'ALL') {
        const hasAccount = post.platformPosts.some(p => p.socialAccountId === accountFilter);
        if (!hasAccount) return false;
      }

      return true;
    });
  }, [posts, statusFilter, platformFilter, accountFilter]);

  // Group by date
  const postsByDate = useMemo(() => {
    const grouped: Record<string, PostItem[]> = {};
    filteredPosts.forEach((post) => {
      const d = getPostCalendarDate(post);
      if (!grouped[d]) grouped[d] = [];
      grouped[d].push(post);
    });
    
    // Sort posts within each date
    Object.keys(grouped).forEach(k => {
      grouped[k].sort((a, b) => {
        if (!a.scheduledFor) return 1;
        if (!b.scheduledFor) return -1;
        return new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime();
      });
    });
    return grouped;
  }, [filteredPosts]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = new Date(year, month, 1).getDay();

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };
  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };
  const handleToday = () => {
    setCurrentDate(createDateFromDateKey(getTodayDateKey(WORKSPACE_TIMEZONE)));
    setSelectedDateKey(getTodayDateKey(WORKSPACE_TIMEZONE));
  };

  const handleDayClick = (dateKey: string) => {
    setSelectedDateKey(dateKey);
    setViewMode('DAY');
  };

  const selectedDatePosts = postsByDate[selectedDateKey] || [];

  const renderStatusBadge = (status: string) => {
    const conf = getStatusColorClasses(status);
    return (
      <span className={`px-2 py-0.5 text-[9px] uppercase font-bold rounded-md ${conf.badge}`}>
        {conf.label}
      </span>
    );
  };

  return (
    <AppLayout title="Content Calendar">
      <div className="max-w-[1440px] w-full mx-auto">
      {/* Calendar Hero */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-white via-[#FFF9F5] to-orange-50/50 border border-slate-200/90 mb-8 p-6 md:p-8 shadow-xs">
        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center gap-6">
          <div className="w-14 h-14 rounded-2xl bg-[#FFF4EE] border border-orange-200 flex items-center justify-center shadow-xs shrink-0">
            <CalendarIcon className="w-7 h-7 text-[#F16A21]" />
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1.5 text-slate-500 text-sm font-semibold">
              <Link href="/dashboard" className="hover:text-slate-900 transition-colors">← Back to Dashboard</Link>
            </div>
            <div className="flex items-center gap-2 mb-1.5">
              <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">Content Calendar</h1>
            </div>
            <p className="text-slate-600 max-w-xl text-sm md:text-base">
              Plan, manage, and schedule your multi-platform social media broadcasts.
            </p>
          </div>
        </div>
      </div>

      {/* FILTERS */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 mb-6 flex flex-wrap gap-4 shadow-xs">
        <div className="flex-1 min-w-[150px]">
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Status</label>
          <select 
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
          >
            <option value="ALL">All Statuses</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="PUBLISHED">Published</option>
            <option value="PROCESSING">Processing</option>
            <option value="FAILED">Failed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>

        <div className="flex-1 min-w-[150px]">
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Platform</label>
          <select 
            value={platformFilter}
            onChange={e => setPlatformFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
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

        <div className="flex-1 min-w-[150px]">
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Account</label>
          <select 
            value={accountFilter}
            onChange={e => setAccountFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
          >
            <option value="ALL">All Accounts</option>
            {uniqueAccounts.map(acc => (
              <option key={acc.id} value={acc.id}>{acc.username || acc.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Calendar Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between mb-6 gap-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-2 xl:pb-0">
          <button onClick={handlePrevMonth} className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors flex items-center gap-1.5 font-medium text-sm whitespace-nowrap shadow-xs">
            <ChevronLeft className="w-4 h-4" /> Previous
          </button>
          <button onClick={handleToday} className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 transition-colors font-medium text-sm shadow-xs">
            Today
          </button>
          <div className="flex items-center gap-2 px-4 py-2 rounded-xl border border-orange-200 bg-[#FFF4EE] text-slate-900 font-bold whitespace-nowrap shadow-xs">
            <CalendarIcon className="w-4 h-4 text-[#F16A21]" />
            {monthNames[month]} {year}
          </div>
          <button onClick={handleNextMonth} className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors flex items-center gap-1.5 font-medium text-sm whitespace-nowrap shadow-xs">
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200">
            {(['MONTH', 'WEEK', 'DAY'] as const).map(mode => (
              <button
                key={mode}
                onClick={() => setViewMode(mode)}
                className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-all ${
                  viewMode === mode
                    ? 'bg-[#F16A21] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode.charAt(0) + mode.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
          <Link
            href="/create-post"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white font-bold transition-all shadow-lg shadow-orange-500/25 ml-2"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Schedule</span>
          </Link>
        </div>
      </div>

      {viewMode === 'MONTH' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
              <div
                key={day}
                className="py-3.5 text-center text-[11px] font-bold text-slate-500 uppercase tracking-widest"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 auto-rows-fr">
            {Array.from({ length: firstDayOfMonth }).map((_, i) => (
              <div
                key={`empty-start-${i}`}
                className="min-h-[140px] p-2 border-r border-b border-slate-200/70 bg-slate-50/40"
              />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const dayPosts = postsByDate[dateKey] || [];
              const isToday = dateKey === getTodayDateKey(WORKSPACE_TIMEZONE);

              const displayPosts = dayPosts.slice(0, 3);
              const remainingCount = dayPosts.length - 3;

              return (
                <div
                  key={dateKey}
                  onClick={() => handleDayClick(dateKey)}
                  className={`min-h-[140px] p-2.5 border-r border-b border-slate-200/80 cursor-pointer transition-all relative group ${
                    isToday
                      ? 'bg-[#FFF9F5]'
                      : 'hover:bg-slate-50/80 bg-white'
                  }`}
                >
                  {isToday && (
                    <div className="absolute top-0 left-0 w-full h-[2px] bg-[#F16A21]"></div>
                  )}
                  <div className="flex items-center justify-between mb-2.5">
                    <span
                      className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                        isToday
                          ? 'bg-[#F16A21] text-white shadow-xs'
                          : 'text-slate-600 group-hover:text-slate-900'
                      }`}
                    >
                      {day}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {displayPosts.map((post) => {
                       return (
                        <div
                          key={post.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPost(post);
                          }}
                          className="flex items-center gap-1.5 p-1.5 rounded-lg bg-slate-50 border border-slate-200 hover:border-[#F16A21]/50 transition-colors shadow-2xs"
                        >
                          <div className="flex -space-x-1 shrink-0">
                            {post.platformPosts.slice(0, 2).map((p, idx) => (
                              <PlatformIcon key={idx} platform={p.platform} size={12} className="w-3.5 h-3.5 rounded-sm ring-1 ring-white" />
                            ))}
                            {post.platformPosts.length > 2 && (
                              <div className="w-3.5 h-3.5 rounded-sm ring-1 ring-white bg-slate-700 flex items-center justify-center text-[7px] font-bold text-white z-10">
                                +{post.platformPosts.length - 2}
                              </div>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-700 font-medium truncate flex-1">
                            {post.scheduledFor ? formatTimeInTimeZone(post.scheduledFor, getPostTimezone(post)) : 'Draft'}
                          </span>
                          <div
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusColorClasses(post.status).dot}`}
                            title={`Status: ${getStatusColorClasses(post.status).label}`}
                          />
                        </div>
                       )
                    })}
                    {remainingCount > 0 && (
                      <div className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 px-1 mt-1 text-center bg-slate-100 rounded py-1 border border-slate-200">
                        +{remainingCount} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {viewMode !== 'MONTH' && (
        <div className="bg-white border border-slate-200/90 rounded-3xl p-8 shadow-xs">
          <div className="text-center py-10">
            <CalendarIcon className="w-12 h-12 text-[#F16A21] mx-auto mb-3" />
            <h3 className="text-lg font-bold text-slate-900">
              {viewMode === 'WEEK' ? 'Week' : 'Day'} View
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              {formatDateInTimeZone(`${selectedDateKey}T00:00:00Z`, 'UTC')}
            </p>
          </div>

          <div className="space-y-4 max-w-3xl mx-auto">
            {selectedDatePosts.length === 0 && !loading ? (
              <div className="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center text-sm text-slate-500">
                No scheduled posts on this date.
              </div>
            ) : (
              selectedDatePosts.map((post) => {
                const isVideo = post.mediaAsset?.mimeType?.startsWith('video/');
                const hasRealThumbnail = !!post.mediaAsset?.thumbnailUrl;
                const hasImageUrl = !!post.mediaAsset?.url && !isVideo;
                const displayImageUrl = hasRealThumbnail ? post.mediaAsset!.thumbnailUrl : (hasImageUrl ? post.mediaAsset!.url : null);
                
                return (
                  <div
                    key={post.id}
                    onClick={() => setSelectedPost(post)}
                    className="cursor-pointer p-4 rounded-2xl bg-slate-50 border border-slate-200 hover:border-[#F16A21]/60 flex items-center justify-between gap-4 transition-all shadow-xs"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-white border border-slate-200 flex flex-col items-center justify-center">
                        <MediaThumbnail
                          mediaAsset={post.mediaAsset || null}
                          className="w-full h-full object-cover"
                          iconClassName="w-5 h-5 text-slate-400"
                        />
                      </div>
                      
                      <div className="min-w-0">
                        <p className="text-sm md:text-base font-bold text-slate-900 line-clamp-1">
                          {post.masterCaption || <span className="text-slate-400 italic">No caption</span>}
                        </p>
                        <div className="flex items-center gap-3 mt-1.5">
                          <div className="flex items-center gap-1.5">
                            {post.platformPosts.map((p) => (
                              <PlatformIcon
                                key={p.id}
                                platform={p.platform}
                                size={16}
                                className="w-4 h-4 rounded"
                              />
                            ))}
                          </div>
                          <span className="text-xs text-slate-500 font-semibold flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5" />
                            {post.scheduledFor
                              ? formatTimeInTimeZone(post.scheduledFor, getPostTimezone(post))
                              : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                      {renderStatusBadge(post.status)}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {selectedPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-3xl p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-6">
              <div className="flex items-center gap-3">
                <CalendarIcon className="w-5 h-5 text-[#F16A21]" />
                <h4 className="text-base md:text-lg font-bold text-slate-900">
                  Post Details
                </h4>
              </div>
              <button
                onClick={() => setSelectedPost(null)}
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-6">
              
              {/* Media Thumbnail */}
              {selectedPost.mediaAsset && (
                <div className="w-full aspect-video rounded-2xl bg-slate-50 overflow-hidden border border-slate-200 flex items-center justify-center relative">
                  <MediaThumbnail
                    mediaAsset={selectedPost.mediaAsset}
                    className="w-full h-full object-cover"
                    iconClassName="w-12 h-12 text-slate-400"
                  />
                </div>
              )}

              <div>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Master Caption
                </span>
                <p className="text-sm md:text-base text-slate-800 mt-1.5 bg-slate-50 p-4 rounded-2xl border border-slate-200 leading-relaxed whitespace-pre-wrap">
                  {selectedPost.masterCaption || <span className="text-slate-400 italic">No caption</span>}
                </p>
              </div>

              <div>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Target Platforms ({selectedPost.platformPosts.length})
                </span>
                <div className="flex flex-col gap-2.5 mt-2">
                  {selectedPost.platformPosts.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold"
                    >
                      <div className="flex items-center gap-2">
                        <PlatformIcon platform={p.platform} size={16} className="w-4 h-4 rounded" />
                        <span className="text-slate-900">{p.socialAccount?.username || p.socialAccount?.name || p.platform}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {renderStatusBadge(p.status)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {selectedPost.platformPosts.some(p => p.errorMessage) && (
                <div className="p-4 rounded-2xl bg-red-50 border border-red-200">
                  <span className="text-xs font-semibold text-red-700 flex items-center gap-1.5 mb-1.5">
                    <AlertCircle className="w-4 h-4" /> Errors
                  </span>
                  <div className="space-y-1">
                    {selectedPost.platformPosts.filter(p => p.errorMessage).map(p => (
                      <p key={p.id} className="text-xs font-bold text-red-600">
                        {p.platform}: {p.errorMessage}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-semibold text-slate-500">Scheduled For</span>
                  <p className="text-sm md:text-base font-bold text-slate-900 mt-1">
                    {selectedPost.scheduledFor
                      ? `${formatDateInTimeZone(
                          selectedPost.scheduledFor,
                          getPostTimezone(selectedPost)
                        )} at ${formatTimeInTimeZone(
                          selectedPost.scheduledFor,
                          getPostTimezone(selectedPost)
                        )}`
                      : 'N/A'}
                  </p>
                  <p className="text-xs font-bold text-[#F16A21] mt-1">
                    {getTimezoneLabel(getPostTimezone(selectedPost))}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-semibold text-slate-500">Global Status</span>
                  <div className="mt-1.5">
                    {renderStatusBadge(selectedPost.status)}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3.5 mt-8 pt-5 border-t border-slate-200">
              <button
                onClick={() => setSelectedPost(null)}
                className="px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Close
              </button>
              {selectedPost.status.toUpperCase() === 'SCHEDULED' ? (
                <Link
                  href="/scheduled"
                  className="px-5 py-2.5 text-sm font-bold text-white bg-[#F16A21] hover:bg-[#D95610] rounded-xl shadow-xs transition-colors"
                >
                  Manage in Queue
                </Link>
              ) : selectedPost.status.toUpperCase() === 'PUBLISHED' ? (
                <Link
                  href="/published"
                  className="px-5 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-colors"
                >
                  View in History
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      )}
      </div>
    </AppLayout>
  );
}
