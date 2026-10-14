'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { 
  ArrowLeft, Shield, CreditCard, Activity, Box 
} from 'lucide-react';

function computePaymentStatus(sub: any) {
  if (!sub || sub.source !== 'MANUAL' || !sub.currentPeriodEnd) return 'FREE';
  const now = new Date();
  
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(sub.currentPeriodEnd);
  const endDate = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  
  const graceEnd = new Date(endDate);
  graceEnd.setDate(graceEnd.getDate() + 3);
  
  if (today.getTime() === endDate.getTime()) return 'DUE';
  if (today < endDate) return 'PAID';
  if (today <= graceEnd) return 'PAST_DUE';
  return 'EXPIRED';
}

export function UserDetailClient({ detail, plans, csrfToken: initialCsrfToken }: { detail: any, plans: any[], csrfToken?: string }) {
  const router = useRouter();
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<string>(plans[0]?.code || 'FREE');

  const handleAction = async (action: string, payload: any = {}) => {
    setLoadingAction(action);
    setMessage(null);
    try {
      let activeCsrfToken = initialCsrfToken;
      if (!activeCsrfToken && typeof document !== 'undefined') {
        const match = document.cookie.match(/(?:^|;\s*)(?:postnexa_csrf_token|csrf_token)=([^;]+)/);
        if (match && match[1]) activeCsrfToken = decodeURIComponent(match[1]);
      }
      if (!activeCsrfToken) {
        try {
          const csrfRes = await fetch('/api/csrf');
          if (csrfRes.ok) {
            const csrfData = await csrfRes.json();
            activeCsrfToken = csrfData.csrfToken;
          }
        } catch {}
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (activeCsrfToken) {
        headers['X-CSRF-Token'] = activeCsrfToken;
      }

      const res = await fetch(`/api/super-admin/users/${detail.user.id}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action, ...payload })
      });
      let data: any = {};
      const text = await res.text();
      if (text) {
        try {
          data = JSON.parse(text);
        } catch (e) {
          console.error('Failed to parse JSON:', text);
        }
      }
      
      if (!res.ok) {
        throw new Error(data.error || `Action failed (${res.status})`);
      }
      
      setMessage({ 
        type: 'success', 
        text: data.message || 'Action successful' 
      });
      router.refresh();
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setLoadingAction(null);
    }
  };

  const isSuspended = detail.user.status === 'SUSPENDED';

  return (
    <div className="space-y-8 pb-12">
      <div>
        <Link href="/super-admin/users" className="inline-flex items-center text-xs font-bold text-slate-500 hover:text-slate-800 mb-4 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back to Users
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-orange-50 border border-orange-200 text-[#F16A21] flex items-center justify-center text-xl font-black">
              {detail.user.firstName[0]}{detail.user.lastName[0]}
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 flex items-center gap-2">
                {detail.user.firstName} {detail.user.lastName}
                {detail.user.systemRole === 'SUPER_ADMIN' && (
                  <Shield className="w-5 h-5 text-amber-500" />
                )}
              </h1>
              <p className="text-sm text-slate-500">{detail.user.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {isSuspended ? (
              <button
                onClick={() => handleAction('unsuspend')}
                disabled={!!loadingAction}
                className="px-4 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-xs hover:bg-emerald-100 transition-all shadow-xs"
              >
                {loadingAction === 'unsuspend' ? 'Working...' : 'Unsuspend Account'}
              </button>
            ) : (
              <button
                onClick={() => handleAction('suspend', { reason: 'Admin action' })}
                disabled={!!loadingAction}
                className="px-4 py-2 rounded-xl bg-red-50 text-red-700 border border-red-200 font-bold text-xs hover:bg-red-100 transition-all shadow-xs"
              >
                {loadingAction === 'suspend' ? 'Working...' : 'Suspend Account'}
              </button>
            )}
          </div>
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-xl text-xs font-bold border ${message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'}`}>
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Workspace & Plan Info */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-xs">
            <h2 className="text-base font-black text-slate-900 mb-5 flex items-center gap-2">
              <Box className="w-4 h-4 text-[#F16A21]" /> Workspace Details
            </h2>
            {detail.workspace ? (
              <div className="grid grid-cols-2 gap-5">
                <div>
                  <p className="text-[11px] text-slate-400 font-bold uppercase mb-1">Name</p>
                  <p className="text-sm font-bold text-slate-900">{detail.workspace.name}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400 font-bold uppercase mb-1">Status</p>
                  <p className="text-sm font-bold text-slate-900">{detail.workspace.status}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400 font-bold uppercase mb-1">Effective Plan</p>
                  <p className="text-sm font-black text-[#F16A21]">{detail.entitlements?.plan.name || 'Free'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400 font-bold uppercase mb-1">Entitlement Source</p>
                  <p className="text-sm font-bold text-slate-700">{detail.entitlements?.source || 'FREE'}</p>
                </div>
              </div>
            ) : (
              <p className="text-slate-400 text-xs font-medium">No workspace associated with this user.</p>
            )}
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-xs">
            <h2 className="text-base font-black text-slate-900 mb-5 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#F16A21]" /> Administrative Actions
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <h3 className="text-xs font-bold text-slate-800 mb-2">Change Plan Tier</h3>
                <div className="flex gap-2">
                  <select 
                    id="planSelect"
                    value={selectedPlan}
                    onChange={(e) => setSelectedPlan(e.target.value)}
                    className="flex-1 bg-white border border-slate-200 rounded-lg text-xs px-2.5 py-1.5 text-slate-900 font-medium focus:outline-none focus:border-[#F16A21]"
                  >
                    {plans.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}
                  </select>
                  <button 
                    onClick={() => handleAction('change_plan', { planCode: selectedPlan })}
                    disabled={!!loadingAction}
                    className="px-3 py-1.5 bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold rounded-lg transition-all"
                  >
                    Assign
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <h3 className="text-xs font-bold text-slate-800 mb-2">Complimentary Access</h3>
                <div className="flex gap-2">
                  <button 
                    onClick={() => handleAction('grant_complimentary_access', { planCode: 'PRO', lifetime: false, expiresAt: new Date(Date.now() + 30*24*3600*1000).toISOString() })}
                    disabled={!!loadingAction}
                    className="flex-1 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold rounded-lg transition-colors"
                  >
                    Grant 30 Days Pro
                  </button>
                  <button 
                    onClick={() => handleAction('revoke_override')}
                    disabled={!!loadingAction}
                    className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold rounded-lg transition-colors"
                    title="Revoke Overrides"
                  >
                    Revoke
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2">
                <h3 className="text-xs font-bold text-slate-800 mb-2">Trial Extension</h3>
                <button 
                  onClick={() => handleAction('extend_trial', { planCode: selectedPlan, days: 14 })}
                  disabled={!!loadingAction}
                  className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold rounded-lg transition-colors"
                >
                  Extend Trial (14 Days)
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Sidebar Activity */}
        <div className="space-y-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-xs">
            <h2 className="text-base font-black text-slate-900 mb-4 flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#F16A21]" /> Recent Activity
            </h2>
            {detail.recentActivity?.length > 0 ? (
              <div className="space-y-3">
                {detail.recentActivity.slice(0, 5).map((act: any) => (
                  <div key={act.id} className="pb-3 border-b border-slate-100 last:border-0 last:pb-0">
                    <p className="text-xs font-bold text-slate-800">{act.action}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{act.details}</p>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {new Date(act.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400 font-medium">No recent activity recorded.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
