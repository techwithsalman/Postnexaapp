"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus, Activity, Trash2, Power, PowerOff, MessageCircle, AlertCircle, BarChart3, Settings2, CheckCircle2 } from "lucide-react";
import { Suspense } from "react";
import { AppLayout } from "@/components/layout/AppLayout";

function InstagramAutoDmContent() {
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
    } else if (searchParams.get("success") === "enabled") {
      setSuccessMsg("Auto DM Enabled");
      setTimeout(() => setSuccessMsg(""), 5000);
    }
    fetchAutomations();
    
    // Add lightweight client-side polling every 5s
    const interval = setInterval(() => {
      fetchAutomations(true);
    }, 5000);

    return () => clearInterval(interval);
  }, [searchParams]);

  const fetchAutomations = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/instagram-auto-dm");
      if (res.ok) {
        const data = await res.json();
        setAutomations(data.rules || []);
        setStats(data.stats || { activeRules: 0, totalRules: 0, totalSent: 0, totalFailed: 0 });
      }
    } catch (error) {
      console.error("Failed to fetch automations", error);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const toggleStatus = async (id: string, currentStatus: boolean) => {
    const newStatus = !currentStatus;
    try {
      const res = await fetch(`/api/instagram-auto-dm/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: newStatus }),
      });
      if (res.ok) {
        fetchAutomations();
      }
    } catch (error) {
      console.error("Failed to update status", error);
    }
  };

  const deleteAutomation = async (id: string) => {
    if (!confirm("Are you sure you want to delete this automation? This action cannot be undone.")) return;
    try {
      const res = await fetch(`/api/instagram-auto-dm/${id}`, { method: "DELETE" });
      if (res.ok) {
        fetchAutomations();
      }
    } catch (error) {
      console.error("Failed to delete", error);
    }
  };

  return (
    <div className="max-w-[1440px] w-full mx-auto">
      {successMsg && (
        <div className="mb-6 p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-sm font-semibold flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-slate-900 flex items-center gap-3">
            Instagram Auto DM
          </h1>
          <p className="text-slate-500 mt-1">Automatically send a private Instagram message when someone comments a matching keyword on your selected content.</p>
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <Link 
            href="/instagram-auto-dm/activity"
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-slate-100 border border-slate-200 hover:bg-slate-200 text-slate-700 px-4 py-2.5 rounded-xl text-sm font-bold transition-all shadow-xs"
          >
            <Activity className="w-4 h-4" />
            Activity
          </Link>
          <Link 
            href="/instagram-auto-dm/create"
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-[#F16A21] hover:bg-[#D95610] text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-lg shadow-orange-500/25 transition-all"
          >
            <Plus className="w-5 h-5" />
            Create Automation
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center p-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#F16A21]"></div>
        </div>
      ) : (
        <>
          {/* Stats Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <div className="bg-white border border-slate-200/90 p-5 rounded-2xl flex flex-col justify-between shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Active Automations</p>
                <Settings2 className="w-4 h-4 text-[#F16A21]" />
              </div>
              <p className="text-3xl font-black text-slate-900 mt-1">{stats.activeRules}</p>
            </div>
            
            <div className="bg-white border border-slate-200/90 p-5 rounded-2xl flex flex-col justify-between shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Total Triggers</p>
                <BarChart3 className="w-4 h-4 text-slate-400" />
              </div>
              <p className="text-3xl font-black text-slate-900 mt-1">{stats.totalRules}</p>
            </div>
            
            <div className="bg-white border border-slate-200/90 p-5 rounded-2xl flex flex-col justify-between shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">DMs Sent</p>
                <MessageCircle className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-3xl font-black text-slate-900 mt-1">{stats.totalSent}</p>
            </div>
            
            <div className="bg-white border border-slate-200/90 p-5 rounded-2xl flex flex-col justify-between shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Failed</p>
                <AlertCircle className="w-4 h-4 text-rose-500" />
              </div>
              <p className="text-3xl font-black text-slate-900 mt-1">{stats.totalFailed}</p>
            </div>
          </div>

          {automations.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center flex flex-col items-center shadow-xs">
              <div className="w-16 h-16 bg-[#FFF4EE] rounded-2xl flex items-center justify-center mb-4 border border-orange-200">
                <MessageCircle className="w-8 h-8 text-[#F16A21]" />
              </div>
              <h2 className="text-xl font-bold text-slate-900 mb-2">No Auto DM automations yet</h2>
              <p className="text-slate-500 max-w-sm mb-6">Create your first rule to automatically send Instagram DMs when people comment a keyword.</p>
              <Link 
                href="/instagram-auto-dm/create"
                className="bg-[#F16A21] hover:bg-[#D95610] text-white px-6 py-2.5 rounded-xl text-sm font-bold shadow-lg shadow-orange-500/25 transition-all"
              >
                Create Automation
              </Link>
            </div>
          ) : (
            <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden overflow-x-auto shadow-xs">
              <table className="w-full text-left border-collapse min-w-[800px]">
                <thead>
                  <tr className="bg-slate-50/80 text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="px-6 py-4 font-semibold">Automation Name</th>
                    <th className="px-6 py-4 font-semibold">Match Rule</th>
                    <th className="px-6 py-4 font-semibold">Status</th>
                    <th className="px-6 py-4 font-semibold text-center">Triggers</th>
                    <th className="px-6 py-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {automations.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-900 text-sm mb-1">{rule.name}</div>
                        <div className="text-xs text-slate-500 flex items-center gap-1">
                          <span>@{rule.socialAccount?.username || "Unknown"}</span>
                          <span className="text-slate-300">•</span>
                          <span title={rule.mediaId}>Post ID: {rule.mediaId.length > 8 ? rule.mediaId.slice(0,8)+'...' : rule.mediaId}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-mono bg-slate-100 text-slate-800 px-2 py-0.5 rounded border border-slate-200">
                              {rule.matchType === 'ANY_COMMENT' ? 'ANY' : rule.keyword}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 uppercase tracking-wider">
                            {rule.matchType === 'ANY_COMMENT' ? 'Any Comment' : rule.matchType === 'EXACT' ? 'Exact Match' : 'Contains Keyword'}
                          </div>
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
                        <div className="flex items-center justify-end gap-1">
                          <button 
                            onClick={() => toggleStatus(rule.id, rule.enabled)}
                            className={`p-2 rounded-lg transition-colors ${rule.enabled ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100' : 'text-slate-400 hover:text-emerald-600 hover:bg-emerald-50'}`}
                            title={rule.enabled ? "Disable Automation" : "Enable Automation"}
                          >
                            {rule.enabled ? <PowerOff className="w-4 h-4" /> : <Power className="w-4 h-4" />}
                          </button>
                          <Link
                            href="/instagram-auto-dm/activity"
                            className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="View Activity"
                          >
                            <Activity className="w-4 h-4" />
                          </Link>
                          <button 
                            onClick={() => deleteAutomation(rule.id)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete"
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
          )}
        </>
      )}
    </div>
  );
}

export default function InstagramAutoDmPage() {
  return (
    <AppLayout title="Instagram Auto DM">
      <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading...</div>}>
        <InstagramAutoDmContent />
      </Suspense>
    </AppLayout>
  );
}


