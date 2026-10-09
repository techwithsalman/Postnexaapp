import React from 'react';
import { ShieldAlert, ArrowRight } from 'lucide-react';
import Link from 'next/link';

export function PlanLimitModal({ isOpen, onClose, feature, limit, plan, message }: any) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-md shadow-2xl">
        <div className="flex items-center gap-3 mb-4 text-[#F16A21]">
          <div className="w-10 h-10 rounded-xl bg-[#FFF4EE] border border-orange-200 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6 text-[#F16A21]" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Plan Limit Reached</h2>
            <p className="text-xs text-slate-600 font-medium">Upgrade to unlock higher limits</p>
          </div>
        </div>
        <p className="text-slate-600 text-sm mb-6 leading-relaxed">
          {message || `You have reached your limit for ${feature} on the ${plan} plan.`}
        </p>
        <div className="flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
          >
            Cancel
          </button>
          <Link
            href="/billing"
            className="flex items-center gap-2 px-4 py-2 bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold rounded-xl shadow-md shadow-orange-500/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
          >
            Upgrade Plan <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}

