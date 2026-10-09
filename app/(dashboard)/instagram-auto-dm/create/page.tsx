"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Save, Loader2, Info, Instagram, Video, Image as ImageIcon, MessageCircle, X } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";

function formatDate(isoStr: string) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function CreateInstagramAutoDmPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [mediaList, setMediaList] = useState<any[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState("");
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [useManualMedia, setUseManualMedia] = useState(false);
  
  const [formData, setFormData] = useState({
    name: "",
    socialAccountId: "",
    mediaId: "", // Optional now, defaults to ANY
    keyword: "",
    matchType: "EXACT",
    message: "",
    includeButton: false,
    buttonLabel: "",
    destinationUrl: "",
    enabled: true,
  });

  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const fetchAccounts = async () => {
      try {
        const res = await fetch("/api/accounts?platform=INSTAGRAM");
        if (res.ok) {
          const data = await res.json();
          const allAccounts = data.accounts || [];
          const igAccounts = allAccounts.filter((acc: any) => acc.platform === 'INSTAGRAM');
          setAccounts(igAccounts);
          if (igAccounts.length > 0) {
            setFormData(prev => ({ ...prev, socialAccountId: igAccounts[0].id }));
          }
        }
      } catch (error) {
        console.error("Failed to fetch accounts", error);
      }
    };
    fetchAccounts();
  }, []);

  useEffect(() => {
    if (!formData.socialAccountId) return;
    const fetchMedia = async () => {
      setLoadingMedia(true);
      setMediaError("");
      try {
        const res = await fetch(`/api/instagram-auto-dm/media?accountId=${formData.socialAccountId}`);
        if (res.ok) {
          const data = await res.json();
          setMediaList(data.media || []);
        } else {
          setMediaError("Unable to fetch media automatically. Please check your token or use manual entry.");
        }
      } catch (error) {
        setMediaError("Error fetching media.");
      } finally {
        setLoadingMedia(false);
      }
    };
    fetchMedia();
  }, [formData.socialAccountId]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    if (type === "checkbox") {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
    
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: "" }));
    }
  };

  const handleMediaSelect = (id: string) => {
    setFormData(prev => ({ ...prev, mediaId: prev.mediaId === id ? "" : id }));
    setIsModalOpen(false);
  };

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.name.trim()) newErrors.name = "Automation Name is required.";
    if (!formData.socialAccountId) newErrors.socialAccountId = "Please select an Instagram account.";
    if (formData.matchType !== 'ANY_COMMENT' && !formData.keyword.trim()) newErrors.keyword = "Trigger Keyword is required.";
    if (!formData.message.trim()) newErrors.message = "Message Content is required.";
    
    if (formData.includeButton) {
      if (!formData.buttonLabel.trim()) newErrors.buttonLabel = "Button Label is required.";
      if (!formData.destinationUrl.trim()) {
        newErrors.destinationUrl = "Destination URL is required.";
      } else if (!/^https?:\/\/.+/.test(formData.destinationUrl)) {
        newErrors.destinationUrl = "Please enter a valid URL (http/https).";
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    
    setLoading(true);

    const payload = { ...formData };
    if (payload.matchType === 'ANY_COMMENT') {
      payload.keyword = 'ANY';
    }
    if (!payload.includeButton) {
      payload.buttonLabel = "";
      payload.destinationUrl = "";
    }

    try {
      const res = await fetch("/api/instagram-auto-dm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      
      if (res.ok) {
        router.push("/instagram-auto-dm?success=1");
      } else {
        const error = await res.json();
        alert(error.error || "Unable to save automation. Please try again.");
      }
    } catch (error) {
      console.error("Submit error", error);
      alert("An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  };

  const selectedAccount = accounts.find(a => a.id === formData.socialAccountId);
  const selectedMedia = mediaList.find(m => m.id === formData.mediaId);

  return (
    <AppLayout>
      <div className="max-w-[1200px] w-full mx-auto pb-16">
        {/* Header Navigation */}
        <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-200/90 mb-8">
          <div className="flex items-center gap-3">
            <Link 
              href="/instagram-auto-dm" 
              className="flex items-center justify-center w-10 h-10 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors shadow-xs"
              title="Back to Automations"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <Instagram className="w-5 h-5 text-[#E4405F]" />
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Create Instagram Auto DM</h1>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">Configure automatic responses when visitors comment on your posts.</p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <Link 
              href="/instagram-auto-dm" 
              className="hidden sm:inline-flex px-4 py-2.5 text-sm font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors"
            >
              Cancel
            </Link>
            <button
              onClick={handleSubmit}
              disabled={loading}
              className="flex items-center gap-2 bg-[#F16A21] hover:bg-[#D95610] text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-lg shadow-orange-500/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {loading ? "Saving..." : "Save Automation"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Main Form Left Column */}
          <div className="lg:col-span-8 space-y-6">
            
            {/* Section 1: Basic Settings */}
            <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
                <div className="w-6 h-6 rounded-md bg-orange-100 text-[#F16A21] font-bold text-xs flex items-center justify-center">
                  1
                </div>
                <h2 className="text-base font-bold text-slate-900">Basic Settings</h2>
              </div>
              
              <div className="p-6 space-y-6">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">Automation Name</label>
                  <input
                    type="text"
                    name="name"
                    value={formData.name}
                    onChange={handleChange}
                    placeholder="e.g., Free Guide Request"
                    className={`w-full bg-white border ${errors.name ? 'border-red-500' : 'border-slate-200'} rounded-xl px-4 py-2.5 text-slate-900 text-sm focus:outline-none focus:border-[#F16A21] focus:ring-1 focus:ring-[#F16A21] transition-all`}
                  />
                  {errors.name && <p className="text-red-600 text-xs mt-1.5 font-medium">{errors.name}</p>}
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">Instagram Account</label>
                  
                  {accounts.length === 0 ? (
                    <div className="p-6 bg-slate-50 border border-slate-200 rounded-xl flex flex-col items-center justify-center gap-3 text-center">
                      <p className="text-sm text-slate-600">No Instagram account connected.</p>
                      <Link href="/accounts" className="text-[#F16A21] text-sm font-bold hover:underline">Connect Instagram</Link>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {accounts.map(acc => (
                        <React.Fragment key={acc.id}>
                          <div 
                            onClick={() => setFormData(prev => ({ ...prev, socialAccountId: acc.id }))}
                            className={`relative cursor-pointer p-3.5 rounded-xl border flex items-center gap-3 transition-all ${formData.socialAccountId === acc.id ? 'bg-orange-50/60 border-[#F16A21] shadow-xs' : 'bg-white border-slate-200 hover:border-slate-300'}`}
                          >
                            <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center overflow-hidden shrink-0 border border-slate-200">
                              {acc.profileImageUrl ? (
                                <img src={acc.profileImageUrl} alt="Profile" className="w-full h-full object-cover" />
                              ) : (
                                <Instagram className="w-5 h-5 text-[#E4405F]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-slate-900 truncate">{acc.name || acc.username}</p>
                              <p className="text-xs text-slate-500 truncate">@{acc.username}</p>
                            </div>
                            
                            {formData.socialAccountId === acc.id && (
                              <div className="w-2.5 h-2.5 rounded-full bg-[#F16A21]"></div>
                            )}
                          </div>
                          
                          {formData.socialAccountId === acc.id && (
                            <div className="col-span-1 sm:col-span-2 mt-1 mb-2 flex justify-end">
                              {!acc.hasAutoDmToken ? (
                                <button 
                                  onClick={(e) => { e.preventDefault(); window.location.href=`/api/oauth/instagram-auto-dm/connect?accountId=${acc.id}`; }}
                                  className="bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold py-2 px-3.5 rounded-lg flex items-center gap-2 shadow-xs transition-all"
                                >
                                  <Instagram className="w-3.5 h-3.5" /> Enable Instagram Auto DM Token
                                </button>
                              ) : (
                                <div className="text-xs font-bold text-emerald-600 flex items-center gap-1.5 px-2">
                                  <div className="w-2 h-2 rounded-full bg-emerald-500"></div> Auto DM Authorized
                                </div>
                              )}
                            </div>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Section 2: Trigger Conditions */}
            <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
                <div className="w-6 h-6 rounded-md bg-orange-100 text-[#F16A21] font-bold text-xs flex items-center justify-center">
                  2
                </div>
                <h2 className="text-base font-bold text-slate-900">Trigger Conditions</h2>
              </div>
              
              <div className="p-6 space-y-6">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-sm font-bold text-slate-700">Trigger Content / Media ID</label>
                    <button 
                      type="button" 
                      onClick={() => setUseManualMedia(!useManualMedia)}
                      className="text-xs text-[#F16A21] hover:text-[#D95610] font-bold transition-colors"
                    >
                      {useManualMedia ? "Use Post Browser" : "Enter ID Manually"}
                    </button>
                  </div>
                  
                  {useManualMedia ? (
                    <input
                      type="text"
                      name="mediaId"
                      value={formData.mediaId}
                      onChange={handleChange}
                      placeholder="e.g., 17981234567890 (Leave blank for ALL posts)"
                      className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 text-sm focus:outline-none focus:border-[#F16A21] focus:ring-1 focus:ring-[#F16A21] transition-all"
                    />
                  ) : (
                    <div className="space-y-3">
                      {!formData.mediaId ? (
                        <div className="p-6 border-2 border-dashed border-slate-200 bg-slate-50/50 rounded-xl flex flex-col items-center justify-center gap-3 transition-colors hover:border-slate-300">
                          <p className="text-sm text-slate-600 text-center max-w-sm">No specific post selected. Automation will trigger on comments across all posts.</p>
                          <button
                            type="button"
                            onClick={() => setIsModalOpen(true)}
                            className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-800 rounded-xl text-sm font-bold transition-colors border border-slate-200 shadow-xs"
                          >
                            Browse Recent Posts
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-start gap-4 p-4 border border-slate-200 bg-slate-50 rounded-xl relative group">
                          {selectedMedia ? (
                            <div className="w-16 h-16 rounded-lg bg-slate-200 shrink-0 overflow-hidden relative">
                              <img src={selectedMedia.thumbnail_url || selectedMedia.media_url} alt="Media" className="w-full h-full object-cover" />
                              <div className="absolute top-1 right-1 bg-black/60 p-0.5 rounded text-white backdrop-blur">
                                {selectedMedia.media_type === 'VIDEO' ? <Video className="w-3 h-3" /> : <ImageIcon className="w-3 h-3" />}
                              </div>
                            </div>
                          ) : (
                            <div className="w-16 h-16 rounded-lg bg-slate-200 shrink-0 flex items-center justify-center">
                              <ImageIcon className="w-6 h-6 text-slate-400" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900 mb-1 truncate">Media ID: {formData.mediaId}</p>
                            {selectedMedia?.caption && (
                              <p className="text-xs text-slate-500 line-clamp-2">{selectedMedia.caption}</p>
                            )}
                          </div>
                          <div className="flex flex-col gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setIsModalOpen(true)}
                              className="text-xs text-slate-700 hover:text-slate-900 bg-white border border-slate-200 px-3 py-1.5 rounded-lg font-bold shadow-xs"
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              onClick={() => setFormData(prev => ({ ...prev, mediaId: "" }))}
                              className="text-xs text-red-600 hover:text-red-700 bg-red-50 border border-red-200 px-3 py-1.5 rounded-lg font-bold"
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-slate-500 mt-2 flex items-start gap-1.5">
                    <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#F16A21]" />
                    Leave blank to trigger on comments across all eligible Instagram posts.
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100">
                  <label className="block text-sm font-bold text-slate-700 mb-3">Trigger Mode</label>
                  <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 mb-4 max-w-md">
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, matchType: 'EXACT' }))}
                      className={`flex-1 py-2 px-3 text-xs font-bold rounded-lg transition-all ${formData.matchType !== 'ANY_COMMENT' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      Keyword Match
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, matchType: 'ANY_COMMENT', keyword: 'ANY' }))}
                      className={`flex-1 py-2 px-3 text-xs font-bold rounded-lg transition-all ${formData.matchType === 'ANY_COMMENT' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      Any Comment
                    </button>
                  </div>

                  {formData.matchType === 'ANY_COMMENT' ? (
                    <div className="bg-orange-50 border border-orange-200 rounded-xl p-4">
                      <p className="text-sm font-semibold text-orange-900 flex items-center gap-2">
                        <MessageCircle className="w-4 h-4 text-[#F16A21]" />
                        Any comment on the selected post will trigger this automation.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                      <div>
                        <label className="block text-sm font-bold text-slate-700 mb-2">Trigger Keyword</label>
                        <input
                          type="text"
                          name="keyword"
                          value={formData.keyword}
                          onChange={handleChange}
                          placeholder="e.g., LINK"
                          className={`w-full bg-white border ${errors.keyword ? 'border-red-500' : 'border-slate-200'} rounded-xl px-4 py-2.5 text-slate-900 text-sm focus:outline-none focus:border-[#F16A21] focus:ring-1 focus:ring-[#F16A21] transition-all`}
                        />
                        {errors.keyword && <p className="text-red-600 text-xs mt-1.5 font-medium">{errors.keyword}</p>}
                      </div>
    
                      <div>
                        <label className="block text-sm font-bold text-slate-700 mb-2">Match Type</label>
                        <select
                          name="matchType"
                          value={formData.matchType}
                          onChange={handleChange}
                          className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 text-sm font-medium focus:outline-none focus:border-[#F16A21] focus:ring-1 focus:ring-[#F16A21] transition-all"
                        >
                          <option value="EXACT">Exact Match</option>
                          <option value="CONTAINS">Contains Keyword</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Section 3: DM Response */}
            <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
                <div className="w-6 h-6 rounded-md bg-orange-100 text-[#F16A21] font-bold text-xs flex items-center justify-center">
                  3
                </div>
                <h2 className="text-base font-bold text-slate-900">Automatic Direct Message</h2>
              </div>
              
              <div className="p-6 space-y-6">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">Message Content</label>
                  <textarea
                    name="message"
                    rows={4}
                    value={formData.message}
                    onChange={handleChange}
                    placeholder="Thanks for commenting! Here is the link you requested 👇"
                    className={`w-full bg-white border ${errors.message ? 'border-red-500' : 'border-slate-200'} rounded-xl px-4 py-3 text-slate-900 text-sm focus:outline-none focus:border-[#F16A21] focus:ring-1 focus:ring-[#F16A21] transition-all resize-y`}
                  ></textarea>
                  <div className="flex items-center justify-between mt-1.5">
                    {errors.message ? (
                      <p className="text-red-600 text-xs font-medium">{errors.message}</p>
                    ) : (
                      <p className="text-xs text-slate-500">Supports regular text and emojis.</p>
                    )}
                    <p className="text-xs text-slate-500 font-mono">{formData.message.length}/1000</p>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-6">
                  <label className="flex items-center justify-between cursor-pointer p-4 bg-slate-50 border border-slate-200 rounded-xl hover:border-slate-300 transition-colors">
                    <div>
                      <span className="block text-sm font-bold text-slate-900">Add Action Link Button</span>
                      <span className="block text-xs text-slate-500 mt-0.5">Attach a clickable URL button below your direct message.</span>
                    </div>
                    <div className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${formData.includeButton ? 'bg-[#F16A21]' : 'bg-slate-300'}`}>
                      <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.includeButton ? 'translate-x-6' : 'translate-x-1'}`} />
                    </div>
                    <input type="checkbox" name="includeButton" checked={formData.includeButton} onChange={handleChange} className="hidden" />
                  </label>

                  {formData.includeButton && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 p-5 bg-orange-50/40 border border-orange-200/80 rounded-xl">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">Button Label</label>
                        <input
                          type="text"
                          name="buttonLabel"
                          value={formData.buttonLabel}
                          onChange={handleChange}
                          placeholder="e.g., View Product"
                          className={`w-full bg-white border ${errors.buttonLabel ? 'border-red-500' : 'border-slate-200'} rounded-lg px-3.5 py-2 text-sm text-slate-900 focus:border-[#F16A21] focus:ring-1 focus:ring-[#F16A21]`}
                        />
                        {errors.buttonLabel && <p className="text-red-600 text-xs mt-1 font-medium">{errors.buttonLabel}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">Destination URL</label>
                        <input
                          type="url"
                          name="destinationUrl"
                          value={formData.destinationUrl}
                          onChange={handleChange}
                          placeholder="https://"
                          className={`w-full bg-white border ${errors.destinationUrl ? 'border-red-500' : 'border-slate-200'} rounded-lg px-3.5 py-2 text-sm text-slate-900 focus:border-[#F16A21] focus:ring-1 focus:ring-[#F16A21]`}
                        />
                        {errors.destinationUrl && <p className="text-red-600 text-xs mt-1 font-medium">{errors.destinationUrl}</p>}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Automation Status */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="block text-sm font-bold text-slate-900">Enable Automation</span>
                  <span className="block text-xs text-slate-500 mt-0.5">Activate this rule immediately upon saving.</span>
                </div>
                <div className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${formData.enabled ? 'bg-[#F16A21]' : 'bg-slate-300'}`}>
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                </div>
                <input type="checkbox" name="enabled" checked={formData.enabled} onChange={handleChange} className="hidden" />
              </label>
            </div>
            
          </div>

          {/* Right Column: Summary & Preview */}
          <div className="lg:col-span-4 space-y-6">
            <div className="sticky top-24 space-y-6">
              
              {/* Live Rule Summary */}
              <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-xs">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-4">Rule Summary</h3>
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5"><MessageCircle className="w-4 h-4 text-[#F16A21]" /></div>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {formData.matchType === 'ANY_COMMENT' ? (
                        <span>When someone comments <span className="text-slate-900 font-bold bg-slate-100 px-2 py-0.5 rounded text-xs">ANY</span></span>
                      ) : (
                        <span>When someone comments <span className="text-slate-900 font-bold bg-slate-100 px-2 py-0.5 rounded text-xs">{formData.keyword || "..."}</span></span>
                      )}
                    </p>
                  </div>
                  {formData.mediaId && (
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5"><ImageIcon className="w-4 h-4 text-slate-400" /></div>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        On post <span className="text-slate-900 font-mono bg-slate-100 px-1.5 py-0.5 rounded text-xs">{formData.mediaId}</span>
                      </p>
                    </div>
                  )}
                  <div className="flex items-start gap-3 pl-1">
                    <div className="border-l-2 border-slate-200 h-4"></div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5"><Instagram className="w-4 h-4 text-[#E4405F]" /></div>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      Send a private DM from <span className="font-bold text-slate-900">{selectedAccount ? `@${selectedAccount.username}` : "selected account"}</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* DM Preview */}
              <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden flex flex-col">
                <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-400">DM Preview</span>
                  {selectedAccount && <span className="text-xs font-bold text-slate-500">@{selectedAccount.username}</span>}
                </div>
                
                <div className="p-5 bg-slate-50/60 flex-1 min-h-[180px] flex flex-col justify-end">
                  <div className="flex items-end gap-2 max-w-[90%] mb-2">
                    {selectedAccount?.profileImageUrl ? (
                      <img src={selectedAccount.profileImageUrl} alt="User" className="w-6 h-6 rounded-full object-cover shrink-0" />
                    ) : (
                      <div className="w-6 h-6 rounded-full bg-slate-300 shrink-0"></div>
                    )}
                    <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-4 py-2.5 shadow-xs">
                      <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                        {formData.message || <span className="text-slate-400 italic">Your message will appear here...</span>}
                      </p>
                    </div>
                  </div>
                  
                  {formData.includeButton && formData.buttonLabel && (
                    <div className="pl-8 max-w-[90%]">
                      <div className="w-full bg-white border border-[#F16A21] rounded-xl px-4 py-2 text-center mt-1 shadow-xs">
                        <span className="text-xs font-bold text-[#F16A21]">{formData.buttonLabel}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              
            </div>
          </div>
          
        </div>
      </div>

      {/* Post Selector Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <div>
                <h3 className="text-base font-bold text-slate-900">Select Instagram Post</h3>
                <p className="text-xs text-slate-500">Choose a post to trigger this automation on.</p>
              </div>
              <button 
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-2 rounded-xl hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-6">
              {loadingMedia ? (
                <div className="flex flex-col items-center justify-center py-20 gap-4">
                  <Loader2 className="w-8 h-8 text-[#F16A21] animate-spin" />
                  <p className="text-sm font-medium text-slate-500">Loading recent posts...</p>
                </div>
              ) : mediaError ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
                  <div className="w-12 h-12 rounded-full bg-amber-50 flex items-center justify-center mb-1">
                    <Info className="w-6 h-6 text-amber-600" />
                  </div>
                  <p className="text-sm font-bold text-slate-900">{mediaError}</p>
                  <p className="text-xs text-slate-500 max-w-sm">Make sure you have an active Instagram connection with media permissions.</p>
                </div>
              ) : mediaList.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <Instagram className="w-10 h-10 text-slate-300 mb-3" />
                  <p className="text-sm font-bold text-slate-800">No posts found</p>
                  <p className="text-xs text-slate-500 mt-1">This account has no recent media.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                  {mediaList.map((media) => {
                    const isSelected = formData.mediaId === media.id;
                    const imageUrl = media.thumbnail_url || media.media_url;
                    return (
                      <div
                        key={media.id}
                        onClick={() => handleMediaSelect(media.id)}
                        className={`relative cursor-pointer group rounded-xl overflow-hidden border-2 transition-all bg-white flex flex-col shadow-xs ${isSelected ? 'border-[#F16A21] ring-2 ring-orange-500/20' : 'border-slate-200 hover:border-slate-300'}`}
                      >
                        <div className="relative aspect-square bg-slate-100 w-full overflow-hidden">
                          {imageUrl ? (
                            <img src={imageUrl} alt="Post preview" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              {media.media_type === 'VIDEO' ? <Video className="w-6 h-6 text-slate-400" /> : <ImageIcon className="w-6 h-6 text-slate-400" />}
                            </div>
                          )}
                          
                          <div className="absolute top-2 right-2 bg-black/60 p-1 rounded-md text-white backdrop-blur">
                            {media.media_type === 'VIDEO' ? <Video className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
                          </div>
                        </div>
                        
                        <div className="p-3 bg-white flex-1 flex flex-col justify-between">
                          <p className="text-xs text-slate-700 line-clamp-2 leading-relaxed mb-2">
                            {media.caption || <span className="italic text-slate-400">No caption</span>}
                          </p>
                          <p className="text-[10px] text-slate-400 font-medium">
                            {formatDate(media.timestamp)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
              <p className="text-xs text-slate-500">Only latest media posts shown.</p>
              <button 
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors shadow-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
