import Link from 'next/link';
import { getAdminOverview } from '@/lib/admin-data';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Database,
  HardDrive,
  ShieldCheck,
  Users,
  WalletCards,
} from 'lucide-react';

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

const statIcons = {
  users: Users,
  active: CheckCircle2,
  trial: Clock,
  paid: CreditCard,
  suspended: AlertTriangle,
  workspace: Database,
  accounts: ShieldCheck,
  posts: WalletCards,
  storage: HardDrive,
};

export default async function SuperAdminOverviewPage() {
  const overview = await getAdminOverview();
  const stats = [
    { label: 'Total Users', value: overview.stats.totalUsers, icon: statIcons.users, color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'Active Users', value: overview.stats.activeUsers, icon: statIcons.active, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: 'Trial Users', value: overview.stats.trialUsers, icon: statIcons.trial, color: 'text-sky-600', bg: 'bg-sky-50' },
    { label: 'Paid Users', value: overview.stats.paidUsers, icon: statIcons.paid, color: 'text-purple-600', bg: 'bg-purple-50' },
    { label: 'Suspended Users', value: overview.stats.suspendedUsers, icon: statIcons.suspended, color: 'text-red-600', bg: 'bg-red-50' },
    { label: 'Total Workspaces', value: overview.stats.totalWorkspaces, icon: statIcons.workspace, color: 'text-indigo-600', bg: 'bg-indigo-50' },
    { label: 'Connected Accounts', value: overview.stats.connectedSocialAccounts, icon: statIcons.accounts, color: 'text-amber-600', bg: 'bg-amber-50' },
    { label: 'Posts Published This Month', value: overview.stats.postsPublishedThisMonth, icon: statIcons.posts, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: 'Posts Scheduled', value: overview.stats.postsScheduled, icon: statIcons.trial, color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'Failed Posts', value: overview.stats.failedPosts, icon: statIcons.suspended, color: 'text-rose-600', bg: 'bg-rose-50' },
    { label: 'MRR Placeholder', value: '$0', icon: statIcons.paid, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: 'Storage Used', value: formatBytes(overview.stats.storageUsedBytes), icon: statIcons.storage, color: 'text-teal-600', bg: 'bg-teal-50' },
  ];

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-[#F16A21]">Command Center</p>
          <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">Platform Overview</h2>
          <p className="text-sm text-slate-500 mt-1 max-w-2xl">
            System-wide SaaS metrics, usage statistics, workspace health, and active limits across PostNexa.
          </p>
        </div>
        <Link
          href="/super-admin/users"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold shadow-lg shadow-orange-500/25 transition-all"
        >
          <span>Manage Users</span>
          <ArrowUpRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-start justify-between gap-4">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{stat.label}</p>
                <div className={`p-2 rounded-xl ${stat.bg}`}>
                  <Icon className={`w-4 h-4 ${stat.color}`} />
                </div>
              </div>
              <p className="text-2xl sm:text-3xl font-black text-slate-900 mt-4">{stat.value}</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-2xl bg-white border border-slate-200/90 p-6 shadow-xs">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
            <h3 className="text-base font-black text-slate-900">Recent System Activity</h3>
            <Link href="/super-admin/activity" className="text-xs font-bold text-[#F16A21] hover:text-[#D95610]">
              View All
            </Link>
          </div>
          <div className="space-y-3">
            {overview.recentActivity.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">No system activity recorded yet.</p>
            ) : (
              overview.recentActivity.map((activity) => (
                <div key={activity.id} className="rounded-xl bg-slate-50 border border-slate-100 px-4 py-3">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs font-black text-[#F16A21] uppercase tracking-wider">
                      {activity.action.replaceAll('_', ' ')}
                    </span>
                    <span className="text-xs text-slate-400">{new Date(activity.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-sm text-slate-700 mt-1 font-medium">{activity.details || 'No details recorded.'}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/90 p-6 shadow-xs">
          <h3 className="text-base font-black text-slate-900 pb-4 border-b border-slate-100 mb-4">Recent Users</h3>
          <div className="space-y-3">
            {overview.recentUsers.map((user) => (
              <Link
                key={user.id}
                href={`/super-admin/users/${user.id}`}
                className="block rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-100 px-4 py-3 transition-colors"
              >
                <p className="text-sm font-bold text-slate-900">{user.firstName} {user.lastName}</p>
                <p className="text-xs text-slate-500 mt-0.5">{user.email}</p>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
