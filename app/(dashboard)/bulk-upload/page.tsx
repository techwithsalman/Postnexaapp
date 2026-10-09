'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import {
  Upload,
  Layers,
  Sparkles,
  Calendar,
  Trash2,
  CheckCircle2,
  Sliders,
} from 'lucide-react';
import { zonedDateTimeToUtcIso, WORKSPACE_TIMEZONE } from '@/lib/timezone';

interface SocialAccount {
  id: string;
  platform: string;
  name: string;
  username: string;
  status: string;
}

interface BulkItem {
  id: string;
  mediaAssetId?: string;
  name: string;
  url: string;
  thumbnailUrl?: string;
  size: number;
  mimeType: string;
  caption: string;
  scheduledDate: string;
  scheduledTime: string;
  selectedAccountIds: string[];
  status: 'PENDING' | 'UPLOADING' | 'UPLOADED' | 'ERROR';
}

export default function BulkUploadPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);

  const [items, setItems] = useState<BulkItem[]>([]);
  const [bulkMasterCaption, setBulkMasterCaption] = useState('');
  const [applyToAllVideos, setApplyToAllVideos] = useState(true);

  const [postsPerDay, setPostsPerDay] = useState(3);
  const defaultTimeSlotsForCount = (count: number) => {
    switch (count) {
      case 1: return ['09:00'];
      case 2: return ['09:00', '15:00'];
      case 3: return ['09:00', '12:00', '15:00'];
      case 4: return ['09:00', '12:00', '15:00', '18:00'];
      case 5: return ['09:00', '11:00', '13:00', '15:00', '18:00'];
      case 6: return ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00'];
      default: return Array.from({ length: count }, (_, i) => `${String(9 + i).padStart(2, '0')}:00`);
    }
  };
  
  const handlePostsPerDayChange = (newCount: number) => {
    setPostsPerDay(newCount);
    setTimeSlots(prev => {
      const defaults = defaultTimeSlotsForCount(newCount);
      const newSlots = [];
      for (let i = 0; i < newCount; i++) {
        newSlots.push(prev[i] || defaults[i] || '12:00');
      }
      return newSlots;
    });
    setScheduleGenerated(false);
  };
  
  const [startDate, setStartDate] = useState('2026-09-01');
  const [timeSlots, setTimeSlots] = useState(['09:00', '12:00', '15:00', '18:00', '21:00']);
  const [timezone, setTimezone] = useState(WORKSPACE_TIMEZONE);

  const [saving, setSaving] = useState(false);
  const [successBanner, setSuccessBanner] = useState(false);
  const [scheduleGenerated, setScheduleGenerated] = useState(false);
  const [generateError, setGenerateError] = useState('');

  useEffect(() => {
    async function loadAccounts() {
      try {
        setLoadingAccounts(true);
        const res = await fetch('/api/accounts');
        if (res.ok) {
          const data = await res.json();
          const fetchedAccounts = (data.accounts || []).filter((a: any) => a.status === 'CONNECTED');
          setAccounts(fetchedAccounts);
          setSelectedAccountIds(fetchedAccounts.map((a: any) => a.id));
        }
      } catch (e: any) {
        console.error(e);
      } finally {
        setLoadingAccounts(false);
      }
    }
    loadAccounts();
    
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    setStartDate(`${yyyy}-${mm}-${dd}`);
  }, []);

  const handleApplyBulkCaption = () => {
    if (!bulkMasterCaption) return;
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        caption: bulkMasterCaption,
      }))
    );
  };

  const handleGenerateSchedule = () => {
    setGenerateError('');
    if (items.length === 0) {
      setGenerateError('Upload at least one media file.');
      return;
    }
    if (selectedAccountIds.length === 0) {
      setGenerateError('Select at least one social account.');
      return;
    }
    if (!startDate) {
      setGenerateError('Choose a starting date.');
      return;
    }
    if (timeSlots.slice(0, postsPerDay).some((t) => !t)) {
      setGenerateError(`Set all ${postsPerDay} posting times.`);
      return;
    }

    const slotsToUse = timeSlots.slice(0, postsPerDay);
    const parts = startDate.split('-');
    const yyyyStart = parseInt(parts[0], 10);
    const mmStart = parseInt(parts[1], 10) - 1;
    const ddStart = parseInt(parts[2], 10);

    setItems((prev) =>
      prev.map((item, idx) => {
        const dayOffset = Math.floor(idx / postsPerDay);
        const slotIdx = idx % postsPerDay;
        const targetDate = new Date(yyyyStart, mmStart, ddStart);
        targetDate.setDate(targetDate.getDate() + dayOffset);

        const yyyy = targetDate.getFullYear();
        const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
        const dd = String(targetDate.getDate()).padStart(2, '0');

        return {
          ...item,
          scheduledDate: `${yyyy}-${mm}-${dd}`,
          scheduledTime: slotsToUse[slotIdx],
          selectedAccountIds: applyToAllVideos ? [...selectedAccountIds] : item.selectedAccountIds,
        };
      })
    );
    setScheduleGenerated(true);
  };

  const uploadFile = async (file: File, itemId: string) => {
    try {
      setItems((prev) => prev.map((i) => i.id === itemId ? { ...i, status: 'UPLOADING' } : i));

      const presignedRes = await fetch('/api/upload/presigned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, mimeType: file.type, size: file.size })
      });
      const presignedData = await presignedRes.json();
      if (!presignedRes.ok) throw new Error(presignedData.error);

      const r2Res = await fetch(presignedData.uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type }
      });
      if (!r2Res.ok) throw new Error('Failed to upload to R2');

      const finalizeRes = await fetch('/api/upload/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objectKey: presignedData.objectKey,
          filename: file.name,
          mimeType: file.type,
          size: file.size
        })
      });
      const finalizeData = await finalizeRes.json();
      if (!finalizeRes.ok) throw new Error(finalizeData.error);

      setItems((prev) => prev.map((i) => i.id === itemId ? {
        ...i,
        status: 'UPLOADED',
        mediaAssetId: finalizeData.media.id,
        url: finalizeData.media.url
      } : i));

    } catch (err) {
      console.error(err);
      setItems((prev) => prev.map((i) => i.id === itemId ? { ...i, status: 'ERROR' } : i));
    }
  };

  const handleBatchUpload = (files: FileList | null) => {
    if (!files) return;
    const newItems: BulkItem[] = [];

    Array.from(files).forEach((file, idx) => {
      const id = `bulk_${Date.now()}_${idx}`;
      newItems.push({
        id,
        name: file.name,
        url: '', // will be set after upload
        size: file.size,
        mimeType: file.type || 'video/mp4',
        caption: bulkMasterCaption || `Video content item #${items.length + idx + 1}`,
        scheduledDate: startDate,
        scheduledTime: '12:00',
        selectedAccountIds: [...selectedAccountIds],
        status: 'PENDING',
      });
    });

    setItems((prev) => [...prev, ...newItems]);

    // Start uploads
    const filesArray = Array.from(files);
    newItems.forEach((item, idx) => {
      uploadFile(filesArray[idx], item.id);
    });
  };

  const handleSaveAllBulk = async () => {
    if (items.some(i => i.status === 'UPLOADING' || i.status === 'PENDING')) {
      alert("Please wait for all uploads to complete.");
      return;
    }

    setSaving(true);
    try {
      const payloadItems = items.filter(i => i.status === 'UPLOADED').map(item => {
        const utcIso = zonedDateTimeToUtcIso(item.scheduledDate, item.scheduledTime, timezone);
        
        const platformSettings = accounts
          .filter(a => item.selectedAccountIds.includes(a.id))
          .map(a => ({
            socialAccountId: a.id,
            platform: a.platform,
            customCaption: item.caption,
            contentType: item.mimeType.startsWith('video') ? 'VIDEO' : 'POST',
            visibility: 'PUBLIC',
          }));

        return {
          mediaAssetId: item.mediaAssetId,
          masterCaption: item.caption,
          scheduledFor: utcIso,
          timezone,
          platformSettings
        };
      });

      const res = await fetch('/api/posts/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payloadItems }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setSuccessBanner(true);
      setTimeout(() => {
        router.push('/calendar');
      }, 1500);
    } catch (e: any) {
      console.error(e);
      alert(e.message || 'Failed to save bulk posts');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppLayout title="Bulk Upload & Automatic Schedule Generator">
      <div className="max-w-[1440px] w-full mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
          Batch Media Uploader & Schedule Matrix
        </h1>
        <p className="text-sm md:text-base text-slate-500 mt-1.5">
          Upload up to 50 videos simultaneously and generate multi-day posting schedules automatically.
        </p>
      </div>

      {successBanner && (
        <div className="mb-8 p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>Batch schedule created successfully! Redirecting to Content Calendar...</span>
        </div>
      )}

      {/* Grid: Matrix Settings & Upload Zone */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-10">
        {/* Left: Schedule Matrix Generator (1 Col) */}
        <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-200">
            <Sliders className="w-5 h-5 text-[#F16A21]" />
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              Automatic Matrix Config
            </h3>
          </div>

          <div>
            <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
              Posts Per Day
            </label>
            <select
              value={postsPerDay}
              onChange={(e) => handlePostsPerDayChange(parseInt(e.target.value, 10))}
              className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
            >
              <option value="1">1 Post / Day</option>
              <option value="2">2 Posts / Day</option>
              <option value="3">3 Posts / Day</option>
              <option value="4">4 Posts / Day</option>
              <option value="5">5 Posts / Day</option>
              <option value="6">6 Posts / Day</option>
            </select>
          </div>

          <div>
            <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
              Starting Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => { setStartDate(e.target.value); setScheduleGenerated(false); }}
              className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
            />
          </div>
          
          <div>
            <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
              Posting Times
            </label>
            <div className="space-y-2">
              {timeSlots.slice(0, postsPerDay).map((time, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <div className="w-6 text-xs text-slate-400 font-bold text-right">{idx + 1}.</div>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => {
                      const newSlots = [...timeSlots];
                      newSlots[idx] = e.target.value;
                      setTimeSlots(newSlots);
                      setScheduleGenerated(false);
                    }}
                    className="flex-1 p-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                  />
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
              Timezone
            </label>
            <select
              value={timezone}
              onChange={(e) => { setTimezone(e.target.value); setScheduleGenerated(false); }}
              className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
            >
              <option value="Asia/Karachi">Asia/Karachi (PKT +05:00)</option>
              <option value="UTC">UTC</option>
              <option value="America/New_York">America/New_York (EST)</option>
              <option value="America/Los_Angeles">America/Los_Angeles (PST)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs md:text-sm font-bold text-slate-700 mb-2.5">
              Target Networks
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto">
              {loadingAccounts ? (
                 <span className="text-slate-400 text-sm">Loading...</span>
              ) : accounts.length === 0 ? (
                 <span className="text-slate-400 text-sm">No accounts connected</span>
              ) : accounts.map((acc) => {
                const isChecked = selectedAccountIds.includes(acc.id);
                return (
                  <label
                    key={acc.id}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs md:text-sm font-semibold cursor-pointer transition-colors ${
                      isChecked
                        ? 'bg-[#FFF4EE] border-[#F16A21] text-slate-900'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {
                        setSelectedAccountIds((prev) =>
                          prev.includes(acc.id) ? prev.filter((p) => p !== acc.id) : [...prev, acc.id]
                        );
                        setScheduleGenerated(false);
                      }}
                      className="rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21]"
                    />
                    <PlatformIcon platform={acc.platform} size={16} className="w-4 h-4 rounded" />
                    <span className="truncate">{acc.username || acc.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
          
          {generateError && (
             <div className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 p-3 rounded-xl">
               {generateError}
             </div>
          )}

          <button
            onClick={handleGenerateSchedule}
            className="w-full mt-3 py-3 px-5 rounded-2xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold shadow-lg shadow-orange-500/25 transition-all flex items-center justify-center gap-2"
          >
            <Sparkles className="w-4 h-4" />
            <span>Generate Schedule Matrix</span>
          </button>
        </div>

        {/* Right: Master Caption & Multi-Dropzone (2 Cols) */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs">
            <h3 className="text-sm md:text-base font-bold text-slate-900 uppercase tracking-wider mb-3">
              Bulk Master Caption
            </h3>
            <textarea
              rows={4}
              value={bulkMasterCaption}
              onChange={(e) => setBulkMasterCaption(e.target.value)}
              placeholder="Enter master caption to apply across all uploaded items in this batch..."
              className="w-full p-4 text-sm md:text-base bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] leading-relaxed"
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-4 pt-4 border-t border-slate-200">
              <label className="flex items-center gap-3 text-sm font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToAllVideos}
                  onChange={(e) => setApplyToAllVideos(e.target.checked)}
                  className="rounded-md border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21]"
                />
                <span>Apply caption & networks to all items</span>
              </label>

              <button
                onClick={handleApplyBulkCaption}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-bold text-[#F16A21] border border-slate-200 transition-colors"
              >
                Apply to List
              </button>
            </div>
          </div>

          {/* Multi-Dropzone */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="cursor-pointer border-2 border-dashed border-slate-300 hover:border-[#F16A21] rounded-[32px] p-10 text-center bg-slate-50/60 hover:bg-[#FFF4EE]/30 transition-all group shadow-xs"
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*"
              onChange={(e) => handleBatchUpload(e.target.files)}
              className="hidden"
            />
            <div className="w-12 h-12 rounded-2xl bg-[#FFF4EE] text-[#F16A21] flex items-center justify-center mx-auto mb-3 group-hover:scale-110 transition-transform">
              <Upload className="w-6 h-6" />
            </div>
            <p className="text-base font-bold text-slate-900">
              Drop batch video & image files here to add to queue
            </p>
            <p className="text-xs md:text-sm text-slate-500 mt-1.5">
              Supports multiple files at once (MP4, MOV, JPG, PNG)
            </p>
          </div>
        </div>
      </div>

      {/* Generated Content Batch List */}
      <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs">
        
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 pb-4 border-b border-slate-200 gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-3">
              <Layers className="w-5 h-5 text-[#F16A21]" />
              <h3 className="text-lg md:text-xl font-bold text-slate-900">
                Queued Content Items ({items.length})
              </h3>
            </div>
            {scheduleGenerated && items.length > 0 && (
              <div className="text-sm font-semibold text-slate-500">
                {items.length} videos • {postsPerDay} posts/day • {Math.ceil(items.length / postsPerDay)} publishing days<br/>
                Starts {items[0]?.scheduledDate} • Timezone: {timezone}
              </div>
            )}
          </div>


          <button
            onClick={handleSaveAllBulk}
            disabled={saving || items.length === 0 || !scheduleGenerated || items.some(i => i.status !== 'UPLOADED' && i.status !== 'ERROR')}
            className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-black shadow-lg shadow-orange-500/25 transition-all disabled:opacity-50"
          >
            {saving ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <Calendar className="w-4 h-4" />
                <span>Confirm & Schedule All ({items.length})</span>
              </>
            )}
          </button>
        </div>

        <div className="space-y-4">
          {items.map((item, idx) => (
            <div
              key={item.id}
              className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-5"
            >
              <div className="flex items-center gap-4 overflow-hidden w-full md:w-auto flex-1">
                <span className="w-7 text-center text-sm font-black text-slate-400 shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="w-16 h-16 rounded-xl bg-white overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center shadow-xs">
                  {item.status === 'UPLOADED' && item.url ? (
                     item.mimeType.startsWith('video') ? (
                       <video src={item.url} className="w-full h-full object-cover" />
                     ) : (
                       // eslint-disable-next-line @next/next/no-img-element
                       <img src={item.url} alt="" className="w-full h-full object-cover" />
                     )
                  ) : item.status === 'UPLOADING' ? (
                     <div className="w-6 h-6 border-2 border-[#F16A21] border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <span className="text-xs text-slate-400">Wait</span>
                  )}
                </div>
                <div className="overflow-hidden flex-1">
                  <p className="text-sm md:text-base font-bold text-slate-900 truncate">{item.name}</p>
                  
                  <input 
                    type="text" 
                    value={item.caption}
                    onChange={(e) => {
                      const val = e.target.value;
                      setItems(prev => prev.map(i => i.id === item.id ? { ...i, caption: val } : i));
                    }}
                    className="w-full text-xs md:text-sm mt-1 p-1 bg-transparent border-b border-slate-300 text-slate-800 focus:outline-none focus:border-[#F16A21]"
                    placeholder="Caption..."
                  />

                  <div className="flex items-center gap-1.5 mt-2">
                    {accounts.filter(a => item.selectedAccountIds.includes(a.id)).map(a => (
                       <div key={a.id} className="relative group">
                         <PlatformIcon platform={a.platform} size={16} className="w-4 h-4 rounded" />
                       </div>
                    ))}
                  </div>
                </div>
              </div>

              
              {/* Schedule time controls & delete */}
              <div className="flex flex-col items-start md:items-end justify-center gap-2 shrink-0 pt-3 md:pt-0 border-t md:border-t-0 border-slate-200">
                {scheduleGenerated ? (
                  <div className="flex flex-col items-start md:items-end mb-1">
                    <span className="text-sm font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                      {item.scheduledDate} at {item.scheduledTime}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-1 font-semibold uppercase">{timezone}</span>
                  </div>
                ) : (
                  <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-lg mb-1 border border-amber-200">
                    Needs Schedule Matrix
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
                    className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

            </div>
          ))}
        </div>
      </div>
      </div>
    </AppLayout>
  );
}
