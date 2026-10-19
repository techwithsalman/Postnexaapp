import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import { WORKSPACE_TIMEZONE, formatDateInTimeZone, formatTimeInTimeZone } from '@/lib/timezone';
import { SUPPORTED_PLATFORM_CONFIGS } from '@/lib/platforms';
import {
  Share2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Plus,
  ArrowUpRight,
  Sparkles,
  Calendar as CalendarIcon,
  Activity,
  Layers,
} from 'lucide-react';

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user || !user.activeWorkspace) {
    redirect('/login');
  }

  const workspaceId = user.activeWorkspace.id;
  const workspaceTimezone = user.activeWorkspace.timezone || WORKSPACE_TIMEZONE;

  // Resilient state tracking
  let queryError = false;

  let connectedAccountsCount = 0;
  let scheduledPostsCount = 0;
  let publishedPostsCount = 0;
  let failedPostsCount = 0;
  let draftsCount = 0;
  let connectedAccounts: any[] = [];
  let upcomingPosts: any[] = [];
  let recentActivity: any[] = [];

  try {
    // 1. Sequentially fetch connected accounts (and derive connected accounts count)
    connectedAccounts = await prisma.socialAccount.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'asc' },
    });
    connectedAccountsCount = connectedAccounts.filter((acc) => acc.status === 'CONNECTED').length;

    // 2. Sequentially fetch upcoming scheduled posts
    upcomingPosts = await prisma.contentPost.findMany({
      where: { workspaceId, status: 'SCHEDULED' },
      include: {
        mediaAsset: true,
        platformPosts: {
          include: {
            socialAccount: true,
          },
        },
      },
      orderBy: { scheduledFor: 'asc' },
      take: 5,
    });

    // 3. Sequentially fetch recent activity logs
    recentActivity = await prisma.activityLog.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 6,
    });

    // 4. Sequentially compute post counts
    // Attempt groupBy first; if PgBouncer restricts groupBy, fall back to sequential counts
    try {
      const postCountsGroup = await prisma.contentPost.groupBy({
        by: ['status'],
        where: { workspaceId },
        _count: { id: true },
      });

      const countsByStatus: Record<string, number> = {};
      for (const row of (postCountsGroup || [])) {
        if (row?.status && row?._count) {
          countsByStatus[row.status] = row._count.id;
        }
      }

      scheduledPostsCount = countsByStatus['SCHEDULED'] || 0;
      publishedPostsCount =
        (countsByStatus['PUBLISHED'] || 0) +
        (countsByStatus['INBOX_DRAFT'] || 0) +
        (countsByStatus['PARTIALLY_FAILED'] || 0);
      failedPostsCount = countsByStatus['FAILED'] || 0;
      draftsCount = countsByStatus['DRAFT'] || 0;
    } catch (groupErr: any) {
      console.warn('[DashboardPage] groupBy query fallback to sequential count queries:', groupErr?.message);
      scheduledPostsCount = await prisma.contentPost.count({ where: { workspaceId, status: 'SCHEDULED' } });
      publishedPostsCount = await prisma.contentPost.count({
        where: { workspaceId, status: { in: ['PUBLISHED', 'INBOX_DRAFT', 'PARTIALLY_FAILED'] } },
      });
      failedPostsCount = await prisma.contentPost.count({ where: { workspaceId, status: 'FAILED' } });
      draftsCount = await prisma.contentPost.count({ where: { workspaceId, status: 'DRAFT' } });
    }
  } catch (err: any) {
    console.error('[DashboardPage] Failed to fetch workspace statistics:', err?.message || 'Database error');
    queryError = true;
  }

  const allSupportedPlatforms = SUPPORTED_PLATFORM_CONFIGS.map((platform) => ({
    platform: platform.id,
    name: platform.dashboardName,
    desc: platform.dashboardDesc,
  }));

  return (
    <AppLayout
      user={user}
      workspace={{
        name: user.activeWorkspace.name,
        plan: user.activeWorkspace.plan,
      }}
      title="Dashboard Overview"
    >
      <div className="max-w-[1440px] w-full mx-auto space-y-10">
        {/* Premium PostNexa Hero Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#F16A21] via-[#EA5D15] to-[#D95610] p-8 md:p-12 text-white shadow-xl shadow-orange-500/15">
          <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-white/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/20 backdrop-blur-md border border-white/30 text-white text-xs font-bold mb-4 shadow-xs">
                <Sparkles className="w-3.5 h-3.5 text-[#FAE048]" />
                <span>Unified Social Command Center</span>
              </div>
              <h1 className="text-3xl md:text-5xl font-black text-white tracking-tight leading-tight">
                Welcome back, {user.firstName}!
              </h1>
              <p className="text-orange-50 text-base md:text-lg mt-3 leading-relaxed">
                <strong className="text-white font-bold">One Workspace &rarr; Every Platform.</strong> Plan, schedule, and broadcast across Facebook, Instagram, YouTube, TikTok, LinkedIn, and more from PostNexa.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3.5 shrink-0">
              <Link
                href="/create-post"
                className="flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-white hover:bg-orange-50 text-[#F16A21] text-base font-bold shadow-lg shadow-black/10 transition-all hover:scale-[1.02] active:scale-[0.98]"
              >
                <Plus className="w-5 h-5 text-[#F16A21]" />
                <span>Compose Post</span>
              </Link>
              <Link
                href="/bulk-upload"
                className="flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/30 text-base font-bold backdrop-blur-md transition-all shadow-xs"
              >
                <Layers className="w-5 h-5 text-white" />
                <span>Bulk Upload</span>
              </Link>
            </div>
          </div>
        </div>

        {/* Database Degradation Warning Banner */}
        {queryError && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-amber-50/90 border border-amber-200 text-amber-900 shadow-xs">
            <div className="flex items-start sm:items-center gap-3">
              <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-amber-950">
                  Workspace statistics are temporarily unavailable
                </p>
                <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                  We could not fetch live post counters from the database right now. Your scheduled posts, social credentials, and media files are completely safe.
                </p>
              </div>
            </div>
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 transition-colors shadow-xs"
            >
              Retry
            </Link>
          </div>
        )}

        {/* Spacious Stat Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 md:gap-5">
          {/* Connected Card */}
          <div className="relative overflow-hidden p-5 md:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-xs hover:shadow-card-hover hover:border-orange-200 transition-all flex flex-col justify-between min-h-[140px] group">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-orange-50 text-[#F16A21] border border-orange-100 shadow-xs">
                <Share2 className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Connected
              </span>
            </div>
            <div>
              <p className="text-3xl md:text-4xl font-black text-slate-900">
                {queryError ? '—' : connectedAccountsCount}
              </p>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                {queryError ? 'Unavailable' : 'Active channels'}
              </p>
            </div>
          </div>

          {/* Scheduled Card */}
          <div className="relative overflow-hidden p-5 md:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-xs hover:shadow-card-hover hover:border-orange-200 transition-all flex flex-col justify-between min-h-[140px] group">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 shadow-xs">
                <Clock className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Scheduled
              </span>
            </div>
            <div>
              <p className="text-3xl md:text-4xl font-black text-slate-900">
                {queryError ? '—' : scheduledPostsCount}
              </p>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                {queryError ? 'Unavailable' : 'Ready in queue'}
              </p>
            </div>
          </div>

          {/* Published Card */}
          <div className="relative overflow-hidden p-5 md:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-xs hover:shadow-card-hover hover:border-orange-200 transition-all flex flex-col justify-between min-h-[140px] group">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 shadow-xs">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Published
              </span>
            </div>
            <div>
              <p className="text-3xl md:text-4xl font-black text-slate-900">
                {queryError ? '—' : publishedPostsCount}
              </p>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                {queryError ? 'Unavailable' : 'Live broadcasts'}
              </p>
            </div>
          </div>

          {/* Failed Card */}
          <div className="relative overflow-hidden p-5 md:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-xs hover:shadow-card-hover hover:border-orange-200 transition-all flex flex-col justify-between min-h-[140px] group">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 shadow-xs">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Failed
              </span>
            </div>
            <div>
              <p className="text-3xl md:text-4xl font-black text-slate-900">
                {queryError ? '—' : failedPostsCount}
              </p>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                {queryError ? 'Unavailable' : 'Needs attention'}
              </p>
            </div>
          </div>

          {/* Drafts Card */}
          <div className="col-span-2 sm:col-span-1 relative overflow-hidden p-5 md:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-xs hover:shadow-card-hover hover:border-orange-200 transition-all flex flex-col justify-between min-h-[140px] group">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-slate-100 text-slate-600 border border-slate-200 shadow-xs">
                <FileText className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Drafts
              </span>
            </div>
            <div>
              <p className="text-3xl md:text-4xl font-black text-slate-900">
                {queryError ? '—' : draftsCount}
              </p>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                {queryError ? 'Unavailable' : 'Unpublished ideas'}
              </p>
            </div>
          </div>
        </div>

        {/* Connected Accounts Section */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <div>
              <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                Connected Social Channels
              </h2>
              <p className="text-sm md:text-base text-slate-600 mt-1">
                Live status and account connections across all supported networks
              </p>
            </div>
            <Link
              href="/accounts"
              className="text-sm md:text-base font-bold text-[#F16A21] hover:text-[#D95610] flex items-center gap-1.5 transition-colors"
            >
              <span>Manage All Channels</span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>

          {queryError ? (
            <div className="p-6 rounded-2xl border border-dashed border-amber-200 bg-amber-50/50 text-center">
              <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-800">
                Channel connections preview temporarily unavailable
              </p>
              <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                Your linked social accounts remain safely stored. You can manage and verify accounts in Social Accounts.
              </p>
              <Link
                href="/accounts"
                className="inline-flex items-center gap-2 mt-4 px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold shadow-xs transition-colors"
              >
                <span>Open Social Accounts</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {allSupportedPlatforms.map((plat) => {
                const connectedAcc = connectedAccounts.find(
                  (acc) => acc.platform === plat.platform
                );
                const hasAccount = !!connectedAcc;
                const isConnected = hasAccount && connectedAcc.status === 'CONNECTED';
                const needsReconnect =
                  hasAccount &&
                  (connectedAcc.status === 'EXPIRED' ||
                    connectedAcc.status === 'NEEDS_RECONNECTION');

                return (
                  <div
                    key={plat.platform}
                    className={`p-5 rounded-2xl border transition-all flex flex-col justify-between min-h-[150px] ${
                      isConnected
                        ? 'bg-white border-slate-200/90 hover:border-orange-200 shadow-xs hover:shadow-card-hover'
                        : needsReconnect
                        ? 'bg-amber-50/60 border-amber-200/80 hover:border-amber-300 shadow-xs'
                        : 'bg-slate-50/70 border-slate-200/60 opacity-90'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3.5">
                          <PlatformIcon platform={plat.platform} size={36} className="w-9 h-9 rounded-xl shrink-0" />
                          <div>
                            <h3 className="text-base font-bold text-slate-900">
                              {hasAccount ? connectedAcc.name : plat.name}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              {hasAccount ? `@${connectedAcc.username}` : plat.desc}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                            isConnected
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : needsReconnect
                              ? 'bg-amber-100 text-amber-800 border border-amber-300'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isConnected ? 'bg-emerald-500' : needsReconnect ? 'bg-amber-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>
                            {isConnected
                              ? 'Connected'
                              : needsReconnect
                              ? 'Reconnect Required'
                              : 'Disconnected'}
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end text-xs">
                      {isConnected ? (
                        <Link
                          href="/accounts"
                          className="text-[#F16A21] hover:text-[#D95610] font-bold transition-colors"
                        >
                          Configure &rarr;
                        </Link>
                      ) : needsReconnect ? (
                        <Link
                          href="/accounts"
                          className="text-amber-700 hover:text-amber-900 font-bold transition-colors flex items-center gap-1"
                        >
                          Reconnect Account &rarr;
                        </Link>
                      ) : (
                        <Link
                          href="/accounts"
                          className="text-slate-600 hover:text-slate-900 font-bold transition-colors"
                        >
                          Connect &rarr;
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Grid: Upcoming Scheduled Posts & Recent Activity */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Upcoming Posts Feed (2 Cols) */}
          <div className="lg:col-span-2 bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs flex flex-col justify-between min-w-0">
            <div>
              <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <CalendarIcon className="w-5 h-5 text-[#F16A21]" />
                  <h3 className="text-xl font-bold text-slate-900 tracking-tight">
                    Upcoming Scheduled Broadcasts
                  </h3>
                </div>
                <Link
                  href="/scheduled"
                  className="text-sm font-bold text-[#F16A21] hover:text-[#D95610] flex items-center gap-1.5"
                >
                  <span>View Queue ({queryError ? '—' : scheduledPostsCount})</span>
                  <ArrowUpRight className="w-4 h-4" />
                </Link>
              </div>

              {queryError ? (
                <div className="text-center py-12 px-6 border border-dashed border-amber-200 rounded-2xl bg-amber-50/50">
                  <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-800">
                    Queue preview temporarily unavailable
                  </p>
                  <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                    Your scheduled posts are safe in the queue engine. You can inspect your broadcast schedule directly in Scheduled Posts or Content Calendar.
                  </p>
                  <div className="flex items-center justify-center gap-3 mt-4">
                    <Link
                      href="/scheduled"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold shadow-xs transition-colors"
                    >
                      <span>Scheduled Posts</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      href="/create-post"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold shadow-xs transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Compose Post</span>
                    </Link>
                  </div>
                </div>
              ) : upcomingPosts.length === 0 ? (
                <div className="text-center py-12 px-6 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                  <Clock className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-800">
                    No upcoming posts scheduled
                  </p>
                  <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                    Queue your content in advance or click &apos;Seed Demo Data&apos; above to preview realistic workflows.
                  </p>
                  <Link
                    href="/create-post"
                    className="inline-flex items-center gap-2 mt-4 px-4 py-2 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold shadow-xs transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Schedule First Post</span>
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  {upcomingPosts.map((post) => (
                    <div
                      key={post.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-slate-50/70 border border-slate-200/80 hover:border-orange-200 hover:bg-[#FFF9F5] transition-all shadow-xs"
                    >
                      <div className="flex items-center gap-3.5 overflow-hidden flex-1 min-w-0">
                        {/* Media Thumbnail */}
                        <div className="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center">
                          {post.mediaAsset?.thumbnailUrl || post.mediaAsset?.url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={post.mediaAsset.thumbnailUrl || post.mediaAsset.url}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <FileText className="w-6 h-6 text-slate-400" />
                          )}
                        </div>

                        {/* Content Preview & Platform Icons */}
                        <div className="overflow-hidden">
                          <p className="text-sm font-bold text-slate-800 truncate">
                            {post.masterCaption || 'Untitled Post'}
                          </p>
                          <div className="flex items-center gap-2.5 mt-1.5">
                            <div className="flex items-center gap-1">
                              {(post.platformPosts || []).map((p: any) => (
                                <PlatformIcon
                                  key={p.id}
                                  platform={p.platform}
                                  size={16}
                                  className="w-4 h-4 rounded"
                                />
                              ))}
                            </div>
                            <span className="text-xs text-slate-600 font-semibold">
                              &bull; {(post.platformPosts || []).length} channel(s)
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Schedule Time & Action */}
                      <div className="flex items-center justify-between sm:justify-end gap-3.5 shrink-0 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-slate-200">
                        <div className="text-left sm:text-right">
                          <p className="text-sm font-bold text-slate-900">
                            {post.scheduledFor
                              ? formatDateInTimeZone(
                                  post.scheduledFor,
                                  post.timezone || workspaceTimezone
                                )
                              : 'N/A'}
                          </p>
                          <p className="text-xs text-[#F16A21] font-bold">
                            {post.scheduledFor
                              ? formatTimeInTimeZone(
                                  post.scheduledFor,
                                  post.timezone || workspaceTimezone
                                )
                              : ''}
                          </p>
                        </div>
                        <Link
                          href="/scheduled"
                          className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 shadow-xs transition-colors"
                        >
                          Details
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 font-medium">
              <span>Automated Queue Engine: Active</span>
              <Link href="/calendar" className="text-[#F16A21] hover:text-[#D95610] font-bold">
                Open Content Calendar &rarr;
              </Link>
            </div>
          </div>

          {/* Recent Activity Log (1 Col) */}
          <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs flex flex-col justify-between min-w-0">
            <div>
              <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100">
                <Activity className="w-5 h-5 text-[#F16A21]" />
                <h3 className="text-xl font-bold text-slate-900 tracking-tight">
                  Recent Activity
                </h3>
              </div>

              {queryError ? (
                <div className="text-center py-12 text-slate-600 text-xs">
                  Activity logs temporarily unavailable.
                </div>
              ) : recentActivity.length === 0 ? (
                <div className="text-center py-12 text-slate-600 text-xs">
                  No recent activity recorded yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {recentActivity.map((act) => (
                    <div
                      key={act.id}
                      className="p-3.5 rounded-2xl bg-slate-50/70 border border-slate-200/80 text-xs shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#F16A21] uppercase tracking-wider">
                          {String(act.action || 'ACTIVITY').replace(/_/g, ' ')}
                        </span>
                        <span className="text-[10px] text-slate-600 font-medium">
                          {act.createdAt
                            ? formatTimeInTimeZone(act.createdAt, workspaceTimezone) || 'Recently'
                            : 'Recently'}
                        </span>
                      </div>
                      <p className="text-slate-700 mt-1 leading-relaxed break-words [overflow-wrap:anywhere]">
                        {typeof act.details === 'string' ? act.details : String(act.details || '')}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-600 font-semibold">
              Audit Trail Multi-Tenancy Active
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
