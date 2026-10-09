'use client';

import React, { useState } from 'react';
import { CheckCircle2, Save } from 'lucide-react';

const featureFields = [
  ['bulkUploadEnabled', 'Bulk Upload'],
  ['analyticsEnabled', 'Analytics'],
  ['advancedAnalyticsEnabled', 'Advanced Analytics'],
  ['schedulingEnabled', 'Scheduling'],
  ['customCaptionsEnabled', 'Custom Captions'],
  ['prioritySupportEnabled', 'Priority Support'],
] as const;

export function PlansClient({ initialPlans }: { initialPlans: any[] }) {
  const [plans, setPlans] = useState(initialPlans);
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [savedPlanId, setSavedPlanId] = useState<string | null>(null);

  const updatePlanField = (planId: string, field: string, value: string | number | boolean) => {
    setPlans((current) =>
      current.map((plan) => (plan.id === planId ? { ...plan, [field]: value } : plan))
    );
  };

  const savePlan = async (plan: any) => {
    setSavingPlanId(plan.id);
    setSavedPlanId(null);

    const res = await fetch('/api/super-admin/plans', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(plan),
    });
    const data = await res.json();

    if (res.ok) {
      setPlans((current) => current.map((item) => (item.id === plan.id ? data.plan : item)));
      setSavedPlanId(plan.id);
      setTimeout(() => setSavedPlanId(null), 2500);
    } else {
      alert(data.error || 'Failed to save plan.');
    }

    setSavingPlanId(null);
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <p className="text-xs font-black uppercase tracking-wider text-[#F16A21]">Plan Management</p>
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">Plans & Limits</h2>
        <p className="text-sm text-slate-500 mt-1">Edit pricing, usage quotas, feature access, and visibility for all PostNexa tiers.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {plans.map((plan) => (
          <div key={plan.id} className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-black text-[#F16A21] uppercase tracking-wider">{plan.code}</p>
                <input
                  value={plan.name}
                  onChange={(event) => updatePlanField(plan.id, 'name', event.target.value)}
                  className="mt-1 w-full bg-transparent text-xl font-black text-slate-900 focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={plan.active}
                  onChange={(event) => updatePlanField(plan.id, 'active', event.target.checked)}
                  className="rounded border-slate-300 text-[#F16A21] focus:ring-[#F16A21]"
                />
                <span>Active Plan</span>
              </label>
            </div>

            <textarea
              value={plan.description}
              onChange={(event) => updatePlanField(plan.id, 'description', event.target.value)}
              className="w-full min-h-16 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 font-medium focus:outline-none focus:border-[#F16A21]"
            />

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                ['monthlyPrice', 'Monthly ($)'],
                ['yearlyPrice', 'Yearly ($)'],
                ['maxSocialAccounts', 'Accounts'],
                ['monthlyPostLimit', 'Posts/Mo'],
                ['maxTeamMembers', 'Team'],
                ['storageLimitMB', 'Storage MB'],
                ['sortOrder', 'Order'],
              ].map(([field, label]) => (
                <label key={field} className="block">
                  <span className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">{label}</span>
                  <input
                    type="number"
                    value={plan[field]}
                    onChange={(event) => updatePlanField(plan.id, field, Number(event.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]"
                  />
                </label>
              ))}
              <label className="block">
                <span className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Currency</span>
                <input
                  value={plan.currency}
                  onChange={(event) => updatePlanField(plan.id, 'currency', event.target.value.toUpperCase())}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {featureFields.map(([field, label]) => (
                <label key={field} className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs font-bold text-slate-700 cursor-pointer">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(plan[field])}
                    onChange={(event) => updatePlanField(plan.id, field, event.target.checked)}
                    className="rounded border-slate-300 text-[#F16A21] focus:ring-[#F16A21]"
                  />
                </label>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
              {savedPlanId === plan.id ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                  <CheckCircle2 className="w-4 h-4" />
                  Changes saved
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">All modifications are audited.</span>
              )}
              <button
                onClick={() => savePlan(plan)}
                disabled={savingPlanId === plan.id}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold shadow-xs transition-all disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingPlanId === plan.id ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
