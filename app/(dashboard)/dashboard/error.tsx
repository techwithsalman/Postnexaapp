'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCw, Plus, Share2, Clock, Home } from 'lucide-react';

interface DashboardErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function DashboardError({ error, reset }: DashboardErrorProps) {
  useEffect(() => {
    // Log exception for telemetry/observability
    console.error('[PostNexa Dashboard Error Boundary caught exception]:', error);
  }, [error]);

  const handleRetry = () => {
    try {
      reset();
    } catch {
      window.location.reload();
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-lg bg-white rounded-3xl border border-slate-200/90 shadow-xl shadow-slate-200/50 p-8 md:p-10 text-center">
        {/* Warning Icon Badge */}
        <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center mx-auto mb-6 shadow-xs">
          <AlertTriangle className="w-8 h-8" />
        </div>

        <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
          Dashboard Temporarily Unavailable
        </h1>

        <p className="text-sm md:text-base text-slate-600 mt-3 leading-relaxed">
          We encountered an unexpected server exception while preparing your dashboard overview. Your account, social connections, and scheduled broadcasts remain completely safe.
        </p>

        {error?.digest && (
          <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-xs font-mono">
            <span>Reference Digest:</span>
            <span className="font-bold text-slate-800">{error.digest}</span>
          </div>
        )}

        {/* Primary Action: Retry */}
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={handleRetry}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold shadow-md shadow-orange-500/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
          >
            <RotateCw className="w-4 h-4" />
            <span>Retry Loading Dashboard</span>
          </button>

          <Link
            href="/create-post"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-bold border border-slate-200 transition-colors"
          >
            <Plus className="w-4 h-4 text-[#F16A21]" />
            <span>Create Post</span>
          </Link>
        </div>

        {/* Safe Navigation Fallbacks */}
        <div className="mt-8 pt-6 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
          <Link
            href="/accounts"
            className="p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold flex flex-col items-center gap-1.5 transition-colors border border-slate-200/60"
          >
            <Share2 className="w-4 h-4 text-[#F16A21]" />
            <span>Accounts</span>
          </Link>

          <Link
            href="/scheduled"
            className="p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold flex flex-col items-center gap-1.5 transition-colors border border-slate-200/60"
          >
            <Clock className="w-4 h-4 text-amber-600" />
            <span>Queue</span>
          </Link>

          <Link
            href="/"
            className="p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold flex flex-col items-center gap-1.5 transition-colors border border-slate-200/60"
          >
            <Home className="w-4 h-4 text-slate-500" />
            <span>Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
