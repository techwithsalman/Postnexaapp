"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, XCircle, Clock } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { AppLayout } from "@/components/layout/AppLayout";

export default function FacebookAutoDmActivityPage() {
  const [executions, setExecutions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchActivity();
  }, []);

  const fetchActivity = async () => {
    try {
      const res = await fetch("/api/facebook-auto-dm/activity");
      if (res.ok) {
        const data = await res.json();
        setExecutions(data.executions || []);
      }
    } catch (err) {
      console.error("Failed to fetch activity", err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppLayout>
      <div className="max-w-[1440px] w-full mx-auto pb-16">
        <div className="flex items-center gap-4 mb-8">
          <Link 
            href="/facebook-auto-dm"
            className="p-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl hover:text-slate-900 hover:bg-slate-50 transition-colors shadow-xs"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">Facebook Activity Log</h1>
            <p className="text-slate-500 text-sm mt-0.5">Recent automated Facebook direct messages sent to page commenters.</p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center p-12">
            <div className="w-8 h-8 border-4 border-slate-200 border-t-[#F16A21] rounded-full animate-spin" />
          </div>
        ) : executions.length === 0 ? (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-12 text-center flex flex-col items-center shadow-xs">
            <Clock className="w-12 h-12 text-slate-300 mb-3" />
            <h2 className="text-lg font-bold text-slate-900 mb-1">No Activity Yet</h2>
            <p className="text-slate-500 text-sm">When your Facebook automations trigger, logs will appear here in real time.</p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[800px]">
                <thead>
                  <tr className="bg-slate-50 text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                    <th className="px-6 py-4">Time</th>
                    <th className="px-6 py-4">Rule</th>
                    <th className="px-6 py-4">Triggered By</th>
                    <th className="px-6 py-4">Comment</th>
                    <th className="px-6 py-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {executions.map((exec) => (
                    <tr key={exec.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-6 py-4 text-xs font-medium text-slate-500 whitespace-nowrap">
                        {formatDistanceToNow(new Date(exec.createdAt), { addSuffix: true })}
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-900 text-sm">{exec.rule?.name || 'Deleted Rule'}</div>
                        <div className="text-xs text-slate-500">Page: @{exec.socialAccount?.username || 'Connected Page'}</div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-xs font-bold text-slate-800 bg-slate-100 px-2 py-1 rounded-md w-fit">User {exec.commenterId}</div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-xs text-slate-700 max-w-xs truncate italic" title={exec.commentText}>
                          "{exec.commentText}"
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {exec.status === 'SENT' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Sent
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold rounded-full bg-red-50 text-red-700 border border-red-200" title={exec.error}>
                            <XCircle className="w-3.5 h-3.5" />
                            Failed
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
