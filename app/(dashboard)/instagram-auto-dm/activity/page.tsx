"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, XCircle, AlertCircle, MessageCircle } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";

export default function InstagramAutoDmActivityPage() {
  const [activities, setActivities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("ALL"); // ALL, SENT, FAILED, SKIPPED

  const fetchActivities = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/instagram-auto-dm/activity");
      if (res.ok) {
        const data = await res.json();
        setActivities(data.executions || []);
      }
    } catch (error) {
      console.error("Failed to fetch activities", error);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchActivities();
    
    const interval = setInterval(() => {
      fetchActivities(true);
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "SENT":
        return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />;
      case "SKIPPED":
        return <AlertCircle className="w-3.5 h-3.5 text-amber-600" />;
      case "FAILED":
        return <XCircle className="w-3.5 h-3.5 text-red-600" />;
      default:
        return <AlertCircle className="w-3.5 h-3.5 text-slate-500" />;
    }
  };

  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case "SENT":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "SKIPPED":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "FAILED":
        return "bg-red-50 text-red-700 border-red-200";
      default:
        return "bg-slate-100 text-slate-700 border-slate-200";
    }
  };

  const filteredActivities = activities.filter(log => {
    if (filter === "ALL") return true;
    return log.status === filter;
  });

  return (
    <AppLayout>
      <div className="max-w-[1440px] w-full mx-auto pb-16">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <Link 
              href="/instagram-auto-dm" 
              className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-slate-900 transition-colors mb-3"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Automations
            </Link>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 flex items-center gap-3">
              <MessageCircle className="w-7 h-7 text-[#F16A21]" />
              Instagram Activity Log
            </h1>
            <p className="text-slate-500 mt-1">Real-time log of automated trigger executions and direct messages sent.</p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
          {/* Filters */}
          <div className="p-4 border-b border-slate-100 flex items-center gap-2 overflow-x-auto bg-slate-50/50">
            {["ALL", "SENT", "FAILED", "SKIPPED"].map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                  filter === f 
                    ? "bg-[#F16A21] text-white shadow-xs" 
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                {f === "ALL" ? "All Activity" : f.charAt(0) + f.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[850px]">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <th className="px-6 py-4">Timestamp</th>
                  <th className="px-6 py-4">Automation</th>
                  <th className="px-6 py-4">User</th>
                  <th className="px-6 py-4 w-1/4">Comment Trigger</th>
                  <th className="px-6 py-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-slate-500">
                      <div className="flex justify-center">
                        <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-[#F16A21]"></div>
                      </div>
                    </td>
                  </tr>
                ) : filteredActivities.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-slate-500 bg-slate-50/30">
                      No automated activity recorded for this filter.
                    </td>
                  </tr>
                ) : (
                  filteredActivities.map((log: any) => (
                    <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-xs font-medium text-slate-500">
                        {new Date(log.createdAt).toLocaleString(undefined, { 
                          month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' 
                        })}
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-900 text-sm">{log.rule?.name || 'Unknown Rule'}</div>
                        <div className="text-xs text-slate-500 mt-0.5">Account: @{log.socialAccount?.username || 'Unknown'}</div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="font-bold text-slate-800 text-xs bg-slate-100 px-2 py-1 rounded-md">@{log.commenterId}</span>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-xs text-slate-700 line-clamp-2 italic mb-1 font-normal">"{log.commentText}"</div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                          Keyword: <span className="text-[#F16A21] font-bold bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200">{log.rule?.keyword || 'ANY'}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold rounded-full border ${getStatusBadgeClass(log.status)}`}>
                          {getStatusIcon(log.status)}
                          {log.status}
                        </span>
                        {log.error && log.status === "FAILED" && (
                          <div className="mt-1 text-xs text-red-600 max-w-[200px] truncate font-medium" title={log.error}>
                            {log.error}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
