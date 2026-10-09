import { getAdminOverview } from '@/lib/admin-data';
import prisma from '@/lib/prisma';
import { CreditCard, DollarSign, Users, ShieldCheck } from 'lucide-react';

export default async function SuperAdminBillingPage() {
  const [overview, recentPayments] = await Promise.all([
    getAdminOverview(),
    prisma.paymentTransaction.findMany({
      include: { workspace: true, plan: true },
      orderBy: { createdAt: 'desc' },
      take: 8,
    }),
  ]);

  const stats = [
    { label: 'Active Subscriptions', value: overview.stats.activeSubscriptions, icon: ShieldCheck, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: 'Manual Subscriptions', value: overview.stats.manualSubscriptions, icon: CreditCard, color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'Complimentary Users', value: overview.stats.complimentaryUsers, icon: Users, color: 'text-purple-600', bg: 'bg-purple-50' },
    { label: 'Monthly Recurring Revenue', value: '$0', icon: DollarSign, color: 'text-[#F16A21]', bg: 'bg-orange-50' },
  ];

  return (
    <div className="space-y-6 pb-12">
      <div>
        <p className="text-xs font-black uppercase tracking-wider text-[#F16A21]">Revenue & Billing</p>
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">Billing Overview</h2>
        <p className="text-sm text-slate-500 mt-1">Real-time subscription counts, manual billing records, and complimentary access tracking.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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

      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 text-sm font-black text-slate-900 bg-slate-50/50">Recent Transactions</div>
        <div className="divide-y divide-slate-100">
          {recentPayments.length === 0 ? (
            <p className="px-5 py-10 text-sm text-slate-400 text-center">No payment transactions recorded yet.</p>
          ) : (
            recentPayments.map((payment) => (
              <div key={payment.id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors">
                <div>
                  <p className="font-bold text-slate-900 text-sm">{payment.workspace.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{payment.provider} · {payment.reference || 'No reference'}</p>
                </div>
                <div className="text-right">
                  <p className="font-black text-slate-900 text-sm">{payment.currency} {payment.amount}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{payment.plan?.name || 'No plan'} · <span className="font-bold uppercase text-emerald-600">{payment.status}</span></p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
