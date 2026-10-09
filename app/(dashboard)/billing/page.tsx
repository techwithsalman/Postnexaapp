'use client';

import React, { useEffect, useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Check, Minus, Sparkles } from 'lucide-react';

type BillingCycle = 'MONTHLY' | 'YEARLY';
type LimitValue = number | null;

interface BillingPlan {
  id: string;
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  yearlyPrice: number;
  currency: string;
  maxSocialAccounts: LimitValue;
  monthlyPostLimit: LimitValue;
  maxTeamMembers: LimitValue;
  storageLimitMB: LimitValue;
  bulkUploadEnabled: boolean;
  analyticsEnabled: boolean;
  advancedAnalyticsEnabled: boolean;
  schedulingEnabled: boolean;
  customCaptionsEnabled: boolean;
  prioritySupportEnabled: boolean;
  active: boolean;
}

interface BillingSummary {
  plans: BillingPlan[];
  entitlements: {
    plan: {
      code: string;
    };
    source: string;
    override: {
      lifetime: boolean;
      expiresAt: string | null;
    } | null;
  };
}

type FeatureFlagField =
  | 'bulkUploadEnabled'
  | 'analyticsEnabled'
  | 'advancedAnalyticsEnabled'
  | 'schedulingEnabled'
  | 'customCaptionsEnabled'
  | 'prioritySupportEnabled';

const FEATURE_FIELDS: Array<{ field: FeatureFlagField; label: string }> = [
  { field: 'bulkUploadEnabled', label: 'Bulk upload' },
  { field: 'analyticsEnabled', label: 'Analytics' },
  { field: 'advancedAnalyticsEnabled', label: 'Advanced analytics' },
  { field: 'schedulingEnabled', label: 'Scheduling' },
  { field: 'customCaptionsEnabled', label: 'Custom captions' },
  { field: 'prioritySupportEnabled', label: 'Priority support' },
];

const PLAN_BADGES: Record<string, string> = {
  FREE: 'Free Tier',
  STARTER: 'Popular',
  PRO: 'Best Value',
  AGENCY: 'Enterprise',
};

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const numberFormatter = new Intl.NumberFormat('en-US');

function formatDate(value?: string | null) {
  return value ? dateFormatter.format(new Date(value)) : 'Not set';
}

function formatMoney(amount: number, currency: string) {
  const majorAmount = amount / 100;

  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: Number.isInteger(majorAmount) ? 0 : 2,
    }).format(majorAmount);
  } catch {
    return `${currency} ${majorAmount.toFixed(Number.isInteger(majorAmount) ? 0 : 2)}`;
  }
}

function formatQuantityLimit(limit: LimitValue, singular: string, plural: string) {
  if (limit === null) return `Unlimited ${plural}`;
  return `Up to ${numberFormatter.format(limit)} ${limit === 1 ? singular : plural}`;
}

function formatPostLimit(limit: LimitValue) {
  if (limit === null) return 'Unlimited scheduled/published posts per month';
  return `${numberFormatter.format(limit)} scheduled/published ${limit === 1 ? 'post' : 'posts'} per month`;
}

function formatStorageLimit(limit: LimitValue) {
  if (limit === null) return 'Unlimited storage';
  if (limit >= 1024) {
    const gb = limit / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB storage`;
  }

  return `${numberFormatter.format(limit)} MB storage`;
}

function getPlanPrice(plan: BillingPlan, billingCycle: BillingCycle) {
  const amount = billingCycle === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice;
  const freeForever = plan.monthlyPrice === 0 && plan.yearlyPrice === 0;

  return {
    price: formatMoney(amount, plan.currency),
    period: freeForever ? 'forever' : billingCycle === 'YEARLY' ? 'per year' : 'per month',
  };
}

function getAnnualSavings(plans: BillingPlan[]) {
  const savings = plans
    .map((plan) => {
      const monthlyAnnualized = plan.monthlyPrice * 12;
      if (monthlyAnnualized <= 0 || plan.yearlyPrice <= 0 || plan.yearlyPrice >= monthlyAnnualized) {
        return null;
      }

      return Math.round(((monthlyAnnualized - plan.yearlyPrice) / monthlyAnnualized) * 100);
    })
    .filter((value): value is number => value !== null && value > 0);

  return savings.length > 0 ? Math.max(...savings) : null;
}

function getPlanFeatures(plan: BillingPlan) {
  const code = plan.code;
  
  if (code === 'STARTER') {
    return [
      { text: 'Up to 15 connected social accounts', enabled: true },
      { text: '500 scheduled/published posts per month', enabled: true },
      { text: 'Instagram Auto DM: Up to 20 posts', enabled: true },
      { text: 'Bulk video uploads: 100/month', enabled: true },
      { text: 'Up to 2 team members', enabled: true },
      { text: '2 GB storage', enabled: true },
      { text: 'Analytics: Enabled', enabled: true },
      { text: 'Advanced analytics: Disabled', enabled: false },
      { text: 'Scheduling: Enabled', enabled: true },
      { text: 'Custom captions: Enabled', enabled: true },
      { text: 'Priority support: Disabled', enabled: false },
    ];
  } else if (code === 'PRO') {
    return [
      { text: 'Up to 30 connected social accounts', enabled: true },
      { text: '1,500 scheduled/published posts per month', enabled: true },
      { text: 'Instagram Auto DM: Up to 75 posts', enabled: true },
      { text: 'Bulk video uploads: 500/month', enabled: true },
      { text: 'Up to 5 team members', enabled: true },
      { text: '10 GB storage', enabled: true },
      { text: 'Analytics: Enabled', enabled: true },
      { text: 'Advanced analytics: Enabled', enabled: true },
      { text: 'Scheduling: Enabled', enabled: true },
      { text: 'Custom captions: Enabled', enabled: true },
      { text: 'Priority support: Enabled', enabled: true },
    ];
  } else if (code === 'AGENCY') {
    return [
      { text: 'Up to 100 connected social accounts', enabled: true },
      { text: '5,000 scheduled/published posts per month', enabled: true },
      { text: 'Instagram Auto DM: Up to 250 posts', enabled: true },
      { text: 'Bulk video uploads: 2,000/month', enabled: true },
      { text: 'Up to 20 team members', enabled: true },
      { text: '50 GB storage', enabled: true },
      { text: 'Analytics: Enabled', enabled: true },
      { text: 'Advanced analytics: Enabled', enabled: true },
      { text: 'Scheduling: Enabled', enabled: true },
      { text: 'Custom captions: Enabled', enabled: true },
      { text: 'Priority support: Enabled', enabled: true },
    ];
  }
  
  // FREE
  return [
    { text: 'Up to 4 connected social accounts', enabled: true },
    { text: '100 scheduled/published posts per month', enabled: true },
    { text: 'Instagram Auto DM: Up to 3 posts', enabled: true },
    { text: 'Bulk video uploads: 20/month', enabled: true },
    { text: 'Up to 1 team member', enabled: true },
    { text: '500 MB storage', enabled: true },
    { text: 'Analytics: Enabled', enabled: true },
    { text: 'Advanced analytics: Disabled', enabled: false },
    { text: 'Scheduling: Enabled', enabled: true },
    { text: 'Custom captions: Enabled', enabled: true },
    { text: 'Priority support: Disabled', enabled: false },
  ];
}

function getPlanBadge(plan: BillingPlan, isCurrent: boolean) {
  return isCurrent ? 'Current Plan' : PLAN_BADGES[plan.code] || 'Plan';
}

function getPlanButtonText(plan: BillingPlan, isCurrent: boolean) {
  if (isCurrent) return 'Current Active Tier';
  if (plan.code === 'FREE') return `Switch to ${plan.name}`;
  if (plan.code === 'AGENCY') return 'Contact Sales';
  return `Upgrade to ${plan.name}`;
}

export default function BillingPage() {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('YEARLY');
  const [billingSummary, setBillingSummary] = useState<BillingSummary | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadBillingSummary() {
      try {
        const res = await fetch('/api/billing/summary', { cache: 'no-store' });
        if (!res.ok) return;

        const data = await res.json();
        if (!cancelled) {
          setBillingSummary(data);
        }
      } catch (error) {
        console.error('Failed to load billing summary:', error);
      }
    }

    loadBillingSummary();

    return () => {
      cancelled = true;
    };
  }, []);

  const activePlans = (billingSummary?.plans || []).filter((plan) => plan.active);
  const annualSavings = getAnnualSavings(activePlans);
  const effectivePlanCode = billingSummary?.entitlements.plan.code;
  const activeOverride = billingSummary?.entitlements.source === 'OVERRIDE'
    ? billingSummary.entitlements.override
    : null;
  const complimentaryAccessLabel = activeOverride
    ? activeOverride.lifetime
      ? 'Lifetime Complimentary Access'
      : activeOverride.expiresAt
      ? `Complimentary Access until ${formatDate(activeOverride.expiresAt)}`
      : 'Complimentary Access'
    : null;

  return (
    <AppLayout title="Subscription & Billing">
      <div className="text-center max-w-3xl mx-auto mb-12">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#FFF4EE] border border-orange-200 text-[#F16A21] text-sm font-bold mb-4 shadow-xs">
          <Sparkles className="w-4 h-4" />
          <span>Flexible SaaS Plans</span>
        </div>
        <h1 className="text-3xl md:text-5xl font-black text-slate-900 tracking-tight leading-tight">
          Scale your social media operations
        </h1>
        <p className="text-base md:text-lg text-slate-600 mt-3 leading-relaxed">
          Transparent pricing designed for individual creators, high-growth startups, and global marketing agencies.
        </p>

        {/* Billing cycle switch */}
        <div className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-2xl p-1.5 mt-8 text-sm font-bold shadow-xs">
          <button
            onClick={() => setBillingCycle('MONTHLY')}
            className={`px-5 py-2 rounded-xl transition-all ${
              billingCycle === 'MONTHLY'
                ? 'bg-[#F16A21] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Monthly
          </button>
          <button
            onClick={() => setBillingCycle('YEARLY')}
            className={`flex items-center gap-2 px-5 py-2 rounded-xl transition-all ${
              billingCycle === 'YEARLY'
                ? 'bg-[#F16A21] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Annual</span>
            {annualSavings !== null && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-xs font-black">
                Save up to {annualSavings}%
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-16">
        {activePlans.map((plan) => {
          const isCurrent = effectivePlanCode === plan.code;
          const badge = getPlanBadge(plan, isCurrent);
          const { price, period } = getPlanPrice(plan, billingCycle);
          const features = getPlanFeatures(plan);

          return (
            <div
              key={plan.id}
              data-plan-code={plan.code}
              data-current-plan={isCurrent || undefined}
              className={`rounded-3xl p-7 md:p-8 flex flex-col justify-between transition-all relative ${
                plan.code === 'PRO'
                  ? 'bg-white border-2 border-[#F16A21] shadow-xl shadow-orange-500/10 scale-[1.02]'
                  : 'bg-white border border-slate-200/90 shadow-xs hover:border-slate-300'
              }`}
            >
              {plan.code === 'PRO' && (
                <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-[#F16A21] text-white text-xs font-black uppercase tracking-wider shadow-md">
                  {badge}
                </span>
              )}

              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xl font-bold text-slate-900">{plan.name}</h3>
                  {plan.code !== 'PRO' && (
                    <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
                      {badge}
                    </span>
                  )}
                </div>

                <p className="text-xs md:text-sm text-slate-500 min-h-[44px] leading-relaxed">{plan.description}</p>

                <div className="my-6">
                  <span className="text-4xl md:text-5xl font-black text-slate-900">{price}</span>
                  <span className="text-sm text-slate-500 ml-2 font-medium">{period}</span>
                </div>

                {isCurrent && complimentaryAccessLabel && (
                  <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-black text-amber-800">
                    {complimentaryAccessLabel}
                  </div>
                )}

                <div className="space-y-3 pt-5 border-t border-slate-100">
                  {features.map((feature) => {
                    const Icon = feature.enabled ? Check : Minus;

                    return (
                      <div
                        key={feature.text}
                        className={`flex items-start gap-3 text-xs md:text-sm ${
                          feature.enabled ? 'text-slate-700' : 'text-slate-400'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            feature.enabled ? 'text-emerald-600' : 'text-slate-300'
                          }`}
                        />
                        <span>{feature.text}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <button
                disabled={isCurrent}
                onClick={() => alert(`${getPlanButtonText(plan, false)} is ready for stripe/payment checkout integration.`)}
                className={`w-full mt-8 py-3.5 px-5 rounded-2xl text-sm font-black transition-all ${
                  isCurrent
                    ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-default'
                    : plan.code === 'PRO'
                    ? 'bg-[#F16A21] hover:bg-[#D95610] text-white shadow-lg shadow-orange-500/25 hover:scale-[1.02]'
                    : 'bg-[#FFF4EE] hover:bg-orange-100 text-[#F16A21] border border-orange-200'
                }`}
              >
                {getPlanButtonText(plan, isCurrent)}
              </button>
            </div>
          );
        })}
      </div>
    </AppLayout>
  );
}

