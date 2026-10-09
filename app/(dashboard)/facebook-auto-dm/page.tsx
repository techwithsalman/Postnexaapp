"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus, Activity, Trash2, Power, PowerOff, MessageCircle, AlertCircle, BarChart3, Settings2, CheckCircle2 } from "lucide-react";
import { Suspense } from "react";
import { AppLayout } from "@/components/layout/AppLayout";

function FacebookAutoDmContent() {
  const searchParams = useSearchParams();
  const [automations, setAutomations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [successMsg, setSuccessMsg] = useState("");
  const [stats, setStats] = useState({
    activeRules: 0,
    totalRules: 0,
    totalSent: 0,
    totalFailed: 0,
  });

  useEffect(() => {
    if (searchParams.get("success") === "1") {
      setSuccessMsg("Automation created successfully.");
      setTimeout(() => setSuccessMsg(""), 5000);
    }
    fetchAutomations();
  }, [searchParams]);

  const fetchAutomations = async () => {
    try {
      const res = await fetch("/api/facebook-auto-dm");
      if (res.ok) {
        const data = await res.json();
        setAutomations(data.rules || []);
        setStats(data.stats || { activeRules: 0, totalRules: 0, totalSent: 0, totalFailed: 0 });
      }
    } catch (error) {
      console.error("Failed to fetch automations", error);
    } finally {
      setLoading(false);
    }
  };

  const toggleStatus = async (id: string, currentStatus: boolean) => {
    const newStatus = !currentStatus;
    try {
      const res = await fetch(`/api/facebook-auto-dm`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, enabled: newStatus }),
      });
      if (res.ok) {
        fetchAutomations();
      }
    } catch (error) {
      console.error("Failed to update status", error);
    }
  };

  const deleteAutomation = async (id: string) => {
    if (!confirm("Are you sure you want to delete this automation?")) return;
    try {
      const res = await fetch(`/api/facebook-auto-dm?id=${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        fetchAutomations();
      }
    } catch (error) {
      console.error("Failed to delete", error);
    }
  };

  return (
    <div className="max-w-[1440px] w-full mx-auto pb-16">
      {successMsg && (
        <div className="mb-6 p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-sm font-semibold flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-slate-900 flex items-center gap-3">
            Facebook Auto DM
          </h1>
          <p className="text-slate-500 mt-1">Automatically reply to Facebook Page comments with private messenger responses.</p>
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <Link 
            href="/facebook-auto-dm/activity"
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-slate-100 border border-slate-200 hover:bg-slate-200 text-slate-700 px-4 py-2.5 rounded-xl text-sm font-bold transition-all shadow-xs"
          >
            <Activity className="w-4 h-4" />
            Activity Log
          </Link>
          <Link 
            href="/facebook-auto-dm/create"
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-[#F16A21] hover:bg-[#D95610] text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-lg shadow-orange-500/25 transition-all"
          >
            <Plus className="w-4 h-4" />
            New Automation
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center p-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#F16A21]"></div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <div className="bg-white border border-slate-200/90 p-5 rounded-2xl flex flex-col justify-between shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Active Rules</p>
                <Settings2 className="w-4 h-4 text-[#F16A21]" />
              </div>
              <p className="text-3xl font-black text-slate-900">{stats.activeRules}</p>
            </div>
            
            <div className="bg-white border border-slate-200/90 p-5 rounded-2xl flex flex-col justify-between shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Total Triggers</p>
                <BarChart3 className="w-4 h-4 text-slate-400" />
              </div>
              <p className="text-3xl font-black text-slate-900">{stats.totalRules}</p>
            </div>
            
            <div className="bg-white border border-slate-200/90 p-5 rounded-2xl flex flex-col justify-between shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">DMs Sent</p>
                <MessageCircle className="w-4 h-4 text-emerald-500" />
              </div>
              <p className="text-3xl font-black text-slate-900">{stats.totalSent}</p>
            </div>
            
            <div className="bg-white border border-slate-200/90 p-5 rounded-2xl flex flex-col justify-between shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Failed</p>
                <AlertCircle className="w-4 h-4 text-red-500" />
              </div>
              <p className="text-3xl font-black text-slate-900">{stats.totalFailed}</p>
            </div>
          </div>

          {automations.length === 0 ? (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-12 text-center flex flex-col items-center shadow-xs">
              <div className="w-14 h-14 bg-orange-50 rounded-2xl flex items-center justify-center mb-4 border border-orange-100">
                <MessageCircle className="w-7 h-7 text-[#F16A21]" />
              </div>
              <h2 className="text-lg font-bold text-slate-900 mb-1">No Facebook Automations Yet</h2>
              <p className="text-slate-500 text-sm max-w-sm mb-6">Create your first automation to automatically send Facebook direct messages when people comment on your posts.</p>
              <Link 
                href="/facebook-auto-dm/create"
                className="bg-[#F16A21] hover:bg-[#D95610] text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-lg shadow-orange-500/25 transition-all"
              >
                Create Automation
              </Link>
            </div>
          ) : (
            <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[800px]">
                  <thead>
                    <tr className="bg-slate-50 text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                      <th className="px-6 py-4">Automation Name</th>
                      <th className="px-6 py-4">Match Rule</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="px-6 py-4 text-center">Triggers</th>
                      <th className="px-6 py-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {automations.map((rule) => (
                      <tr key={rule.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-6 py-4">
                          <div className="font-bold text-slate-900 text-sm mb-0.5">{rule.name}</div>
                          <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <span>Page: @{rule.socialAccount?.username || "Connected Page"}</span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono text-slate-400" title={rule.postId}>Post: {rule.postId.length > 8 ? rule.postId.slice(0,8)+'...' : (rule.postId || "All")}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-col gap-1">
                            <span className="text-xs font-bold font-mono bg-orange-50 text-[#F16A21] px-2 py-0.5 rounded border border-orange-200 w-fit">
                              {rule.keyword || "ANY"}
                            </span>
                            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                              {rule.matchType === 'EXACT' ? 'Exact Match' : rule.matchType === 'ANY_COMMENT' ? 'Any Comment' : 'Contains Keyword'}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`inline-flex items-center px-2.5 py-1 text-xs font-bold rounded-full border ${rule.enabled ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500 border-slate-200"}`}>
                            {rule.enabled ? "ACTIVE" : "PAUSED"}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="text-sm font-bold text-slate-900">{rule._count?.executions || 0}</span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button 
                              onClick={() => toggleStatus(rule.id, rule.enabled)}
                              className={`p-2 rounded-lg border transition-colors ${rule.enabled ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-slate-200' : 'text-emerald-600 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'}`}
                              title={rule.enabled ? "Pause Automation" : "Resume Automation"}
                            >
                              {rule.enabled ? <PowerOff className="w-4 h-4" /> : <Power className="w-4 h-4" />}
                            </button>
                            <Link
                              href="/facebook-auto-dm/activity"
                              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
                              title="View Activity"
                            >
                              <Activity className="w-4 h-4" />
                            </Link>
                            <button 
                              onClick={() => deleteAutomation(rule.id)}
                              className="p-2 text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors"
                              title="Delete Automation"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function FacebookAutoDmPage() {
  return (
    <AppLayout>
      <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading Facebook Auto DM...</div>}>
        <FacebookAutoDmContent />
      </Suspense>
    </AppLayout>
  );
}
