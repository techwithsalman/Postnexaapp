'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import { AiVideoCaptionModal, AiVideoCaptionResultPayload } from '@/components/ai/AiVideoCaptionModal';
import {
  Upload,
  Layers,
  Sparkles,
  Calendar,
  Trash2,
  CheckCircle2,
  Sliders,
  AlertCircle,
  RotateCcw,
  Clock,
  Loader2,
  XCircle,
  Info,
} from 'lucide-react';
import { zonedDateTimeToUtcIso, WORKSPACE_TIMEZONE, getTodayDateKey } from '@/lib/timezone';
import {
  type TikTokCreatorInfo,
  TIKTOK_POLICY_URLS,
  normalizeTikTokPrivacy,
} from '@/lib/tiktok-compliance';
import {
  saveBulkItemsToStorage,
  loadBulkItemsFromStorage,
  clearBulkItemsStorage,
  updateBulkItemInStorage,
} from '@/lib/storage/indexeddb-bulk';

interface SocialAccount {
  id: string;
  platform: string;
  name: string;
  username: string;
  status: string;
}

export type BulkItemStatus = 'QUEUED' | 'UPLOADING' | 'RETRYING' | 'UPLOADED' | 'ERROR';

export interface BulkItem {
  id: string;
  file?: File | Blob;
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
  status: BulkItemStatus;
  progress: number;
  retryCount: number;
  errorMessage?: string;
  scheduleStatus?: 'IDLE' | 'SCHEDULING' | 'SCHEDULED' | 'FAILED';
  postId?: string;
}

const MAX_BATCH_LIMIT = 50;
const INITIAL_CONCURRENCY = 2;
const MAX_RETRIES = 3;

export default function BulkUploadPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [isAiVideoModalOpen, setIsAiVideoModalOpen] = useState(false);
  const [selectedVideoItem, setSelectedVideoItem] = useState<BulkItem | null>(null);
  const [loadingAccounts, setLoadingAccounts] = useState(true);

  // TikTok Direct Post batch configuration & creator info
  const [tiktokSettings, setTiktokSettings] = useState({
    visibility: 'PUBLIC_TO_EVERYONE',
    allowComments: false,
    allowDuet: false,
    allowStitch: false,
    commercialDisclosureEnabled: false,
    brandOrganicToggle: false,
    brandContentToggle: false,
    tiktokConsentAccepted: false,
  });
  const [tiktokCreatorInfo, setTiktokCreatorInfo] = useState<TikTokCreatorInfo | null>(null);
  const [fetchingTikTokCreatorInfo, setFetchingTikTokCreatorInfo] = useState(false);
  const [tiktokCreatorInfoError, setTiktokCreatorInfoError] = useState('');

  const selectedTikTokAccount = accounts.find(
    (a) => a.platform === 'TIKTOK' && selectedAccountIds.includes(a.id)
  );

  useEffect(() => {
    if (!selectedTikTokAccount?.id) {
      setTiktokCreatorInfo(null);
      setTiktokCreatorInfoError('');
      return;
    }

    let active = true;
    async function fetchCreatorInfo() {
      setFetchingTikTokCreatorInfo(true);
      setTiktokCreatorInfoError('');
      try {
        const res = await fetch(`/api/platforms/tiktok/creator-info?accountId=${encodeURIComponent(selectedTikTokAccount!.id)}`);
        const data = await res.json().catch(() => ({}));
        const info = (data?.creatorInfo || null) as TikTokCreatorInfo | null;
        if (!active) return;
        if (res.ok && info) {
          setTiktokCreatorInfo(info);
          if (info.canPost === false) {
            setTiktokCreatorInfoError(info.errorMessage || 'TikTok creator account cannot currently publish.');
          }
          if (info.privacyLevelOptions && info.privacyLevelOptions.length > 0) {
            setTiktokSettings((prev) => ({
              ...prev,
              visibility: info.privacyLevelOptions!.includes(prev.visibility)
                ? prev.visibility
                : info.privacyLevelOptions![0],
              allowComments: info.commentDisabled ? false : prev.allowComments,
              allowDuet: info.duetDisabled ? false : prev.allowDuet,
              allowStitch: info.stitchDisabled ? false : prev.allowStitch,
            }));
          }
        } else {
          setTiktokCreatorInfoError(data?.error || 'Unable to fetch TikTok creator posting settings.');
        }
      } catch (err: any) {
        if (!active) return;
        setTiktokCreatorInfoError(err?.message || 'Failed to load TikTok creator info.');
      } finally {
        if (active) setFetchingTikTokCreatorInfo(false);
      }
    }
    fetchCreatorInfo();
    return () => { active = false; };
  }, [selectedTikTokAccount?.id]);

  const [items, setItems] = useState<BulkItem[]>([]);
  const itemsRef = useRef<BulkItem[]>(items);
  const activeUploadsRef = useRef<number>(0);

  // Adaptive concurrency: starts at 2, throttles to 1 on server resource pressure, restores on 3 consecutive successes
  const [adaptiveConcurrency, setAdaptiveConcurrency] = useState<number>(INITIAL_CONCURRENCY);
  const concurrencyLimitRef = useRef<number>(INITIAL_CONCURRENCY);
  const consecutiveSuccessRef = useRef<number>(0);

  const [batchId, setBatchId] = useState<string>(() => 'batch_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
  const [schedulingProgress, setSchedulingProgress] = useState<{ current: number; total: number; message: string } | null>(null);
  const [scheduleErrorBanner, setScheduleErrorBanner] = useState<string>('');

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

  const [startDate, setStartDate] = useState(() => getTodayDateKey(WORKSPACE_TIMEZONE));
  const [timeSlots, setTimeSlots] = useState(['09:00', '12:00', '15:00', '18:00', '21:00']);
  const [timezone, setTimezone] = useState(WORKSPACE_TIMEZONE);

  const [saving, setSaving] = useState(false);
  const [successBanner, setSuccessBanner] = useState(false);
  const [scheduleGenerated, setScheduleGenerated] = useState(false);
  const [generateError, setGenerateError] = useState('');
  const [batchWarning, setBatchWarning] = useState('');
  const [restoredBanner, setRestoredBanner] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  // Sync ref whenever items change
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Load connected accounts
  useEffect(() => {
    async function loadAccounts() {
      try {
        setLoadingAccounts(true);
        const res = await fetch('/api/accounts');
        if (res.ok) {
          const data = await res.json();
          const fetchedAccounts = (data.accounts || []).filter((a: any) => a.status === 'CONNECTED');
          setAccounts(fetchedAccounts);
          if (fetchedAccounts.length > 0) {
            setSelectedAccountIds(
              fetchedAccounts.map((a: any) => a.id)
            );
          }
        }
      } catch (err) {
        console.error('Failed to load accounts:', err);
      } finally {
        setLoadingAccounts(false);
      }
    }
    loadAccounts();
  }, []);

  // Restore active batch from IndexedDB on page load / refresh
  useEffect(() => {
    async function restoreFromStorage() {
      try {
        const saved = await loadBulkItemsFromStorage();
        if (saved && saved.items && saved.items.length > 0) {
          const loadedItems = saved.items as BulkItem[];
          setItems(loadedItems);
          itemsRef.current = loadedItems;

          if (saved.metadata) {
            if ((saved.metadata as any).batchId) setBatchId((saved.metadata as any).batchId);
            if (saved.metadata.bulkMasterCaption) setBulkMasterCaption(saved.metadata.bulkMasterCaption);
            if (saved.metadata.startDate) {
              const currentToday = getTodayDateKey(saved.metadata.timezone || timezone || WORKSPACE_TIMEZONE);
              if (saved.metadata.startDate < currentToday) {
                setStartDate(currentToday);
              } else {
                setStartDate(saved.metadata.startDate);
              }
            }
            if (saved.metadata.postsPerDay) setPostsPerDay(saved.metadata.postsPerDay);
            if (saved.metadata.timezone) setTimezone(saved.metadata.timezone);
            if (saved.metadata.scheduleGenerated !== undefined) setScheduleGenerated(saved.metadata.scheduleGenerated);
            if (saved.metadata.selectedAccountIds && saved.metadata.selectedAccountIds.length > 0) {
              setSelectedAccountIds(saved.metadata.selectedAccountIds);
            }
            if (saved.metadata.tiktokSettings) {
              setTiktokSettings((prev) => ({
                ...prev,
                ...saved.metadata!.tiktokSettings,
              }));
            }
          }

          const uploaded = loadedItems.filter(i => i.status === 'UPLOADED').length;
          const failed = loadedItems.filter(i => i.status === 'ERROR').length;
          const queued = loadedItems.filter(i => i.status === 'QUEUED' || i.status === 'UPLOADING' || i.status === 'RETRYING').length;

          setRestoredBanner(
            `Restored ${loadedItems.length} items from browser storage (${uploaded} uploaded, ${failed} failed, ${queued} pending).`
          );

          if (queued > 0) {
            setTimeout(() => {
              pumpQueue();
            }, 300);
          }
        }
      } catch (e) {
        console.warn('Could not restore from IndexedDB:', e);
      }
    }
    restoreFromStorage();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleApplyBulkCaption = () => {
    if (!bulkMasterCaption.trim()) return;
    setItems((prev) => {
      const updated = prev.map((item) => ({
        ...item,
        caption: bulkMasterCaption,
        selectedAccountIds: applyToAllVideos ? [...selectedAccountIds] : item.selectedAccountIds,
      }));
      itemsRef.current = updated;
      saveBulkItemsToStorage(updated, {
        batchId,
        bulkMasterCaption,
        startDate,
        postsPerDay,
        timezone,
        scheduleGenerated,
        selectedAccountIds,
        tiktokSettings,
      });
      return updated;
    });
  };

  const handleGenerateSchedule = () => {
    if (items.length === 0) {
      setGenerateError('Please add video files to the queue before generating schedule.');
      return;
    }
    if (selectedAccountIds.length === 0) {
      setGenerateError('Please select at least one social media account for publishing.');
      return;
    }

    const hasTikTok = selectedAccountIds.some(
      (id) => accounts.find((a) => a.id === id)?.platform === 'TIKTOK'
    );

    if (hasTikTok) {
      const hasVideo = items.some((item) => item.mimeType.startsWith('video'));
      if (!hasVideo) {
        setGenerateError('TikTok Direct Post requires video media. Please add at least one video to your batch to schedule for TikTok.');
        return;
      }
      if (!tiktokSettings.tiktokConsentAccepted) {
        setGenerateError('TikTok publishing consent is required before generating the schedule. Please confirm the TikTok compliance declaration below.');
        return;
      }
      if (tiktokSettings.commercialDisclosureEnabled && !tiktokSettings.brandOrganicToggle && !tiktokSettings.brandContentToggle) {
        setGenerateError('When commercial content disclosure is enabled, please select whether you are promoting your own brand, branded content, or both.');
        return;
      }
    }

    setGenerateError('');
    const slotsToUse = timeSlots.slice(0, postsPerDay);
    const activeStartDate = startDate || getTodayDateKey(timezone || WORKSPACE_TIMEZONE);
    const parts = activeStartDate.split('-');
    const yyyyStart = parseInt(parts[0], 10);
    const mmStart = parseInt(parts[1], 10) - 1;
    const ddStart = parseInt(parts[2], 10);

    setItems((prev) => {
      const updated = prev.map((item, idx) => {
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
      });
      itemsRef.current = updated;
      saveBulkItemsToStorage(updated, {
        batchId,
        bulkMasterCaption,
        startDate,
        postsPerDay,
        timezone,
        scheduleGenerated: true,
        selectedAccountIds,
        tiktokSettings,
      });
      return updated;
    });
    setScheduleGenerated(true);
  };

  // Upload runner with adaptive concurrency, bounded jittered backoff, and strict unrecoverable error gating
  const executeUpload = useCallback(async (itemId: string, file: File | Blob, currentRetry = 0) => {
    let isUnrecoverable = false;

    try {
      // Step 1: Request presigned direct-to-R2 upload URL
      const presignedRes = await fetch('/api/upload/presigned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: (file as any).name || 'video.mp4', mimeType: file.type || 'video/mp4', size: file.size }),
      });

      const presignedContentType = presignedRes.headers.get('content-type') || '';
      let presignedData: any = null;

      if (presignedContentType.includes('application/json')) {
        try {
          presignedData = await presignedRes.json();
        } catch {
          presignedData = null;
        }
      } else {
        const text = await presignedRes.text().catch(() => '');
        if (presignedRes.status === 1102 || text.includes('1102') || text.includes('exceeded resource limits')) {
          throw new Error('Worker CPU limit reached (Cloudflare Error 1102). Draft safe; retrying with adaptive backoff.');
        } else if (presignedRes.status === 1101 || text.includes('1101')) {
          throw new Error('Worker execution error (Cloudflare Error 1101). Draft safe; retrying.');
        } else if (presignedRes.status >= 500) {
          throw new Error(`Server temporarily busy (HTTP ${presignedRes.status}). Draft safe; retrying.`);
        } else {
          throw new Error(`Unexpected server response (HTTP ${presignedRes.status}).`);
        }
      }

      // Check unrecoverable HTTP status codes
      if (presignedRes.status === 401) {
        isUnrecoverable = true;
        throw new Error('Session expired. Please log in again.');
      }
      if (presignedRes.status === 403) {
        isUnrecoverable = true;
        throw new Error(presignedData?.error || 'Plan limit reached or workspace suspended.');
      }
      if (presignedRes.status === 413) {
        isUnrecoverable = true;
        throw new Error('File exceeds the 100 MB streaming limit supported by the server.');
      }
      if (presignedRes.status === 400 && presignedData?.error?.includes('Supported formats')) {
        isUnrecoverable = true;
        throw new Error(presignedData.error);
      }

      if (!presignedRes.ok || !presignedData?.uploadUrl) {
        throw new Error(presignedData?.error || `Failed to acquire presigned R2 upload URL (HTTP ${presignedRes.status})`);
      }

      // Step 2: Direct browser PUT to Cloudflare R2 (or streaming worker endpoint) with live progress tracking
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', presignedData.uploadUrl, true);
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0) {
            const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
            setItems((prev) => {
              const updated = prev.map((i) => (i.id === itemId ? { ...i, progress: percent } : i));
              itemsRef.current = updated;
              return updated;
            });
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else if (xhr.status === 413) {
            isUnrecoverable = true;
            reject(new Error('File exceeds upload limit (HTTP 413)'));
          } else {
            reject(new Error(`Storage rejected upload (HTTP ${xhr.status})`));
          }
        };

        xhr.onerror = () => reject(new Error('Network error uploading directly to R2'));
        xhr.ontimeout = () => reject(new Error('Storage upload connection timed out'));
        xhr.send(file);
      });

      // Step 3: Finalize single-copy MediaAsset in database (idempotent)
      const finalizeRes = await fetch('/api/upload/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objectKey: presignedData.objectKey,
          filename: (file as any).name || 'video.mp4',
          mimeType: file.type || 'video/mp4',
          size: file.size,
        }),
      });

      const finalizeContentType = finalizeRes.headers.get('content-type') || '';
      let finalizeData: any = null;

      if (finalizeContentType.includes('application/json')) {
        try {
          finalizeData = await finalizeRes.json();
        } catch {
          finalizeData = null;
        }
      } else {
        const text = await finalizeRes.text().catch(() => '');
        if (finalizeRes.status === 1102 || text.includes('1102')) {
          throw new Error('Worker CPU limit during registration (Error 1102). Media is safe in R2; retrying.');
        } else if (finalizeRes.status >= 500) {
          throw new Error(`Database busy (HTTP ${finalizeRes.status}). Media is safe in R2; retrying registration.`);
        } else {
          throw new Error(`Unexpected registration response (HTTP ${finalizeRes.status}).`);
        }
      }

      if (!finalizeRes.ok || !finalizeData?.media?.id) {
        throw new Error(finalizeData?.error || `Failed to register media asset (HTTP ${finalizeRes.status})`);
      }

      // Upload completed successfully: Record in state and IndexedDB
      setItems((prev) => {
        const updated = prev.map((i) =>
          i.id === itemId
            ? {
                ...i,
                status: 'UPLOADED' as const,
                progress: 100,
                mediaAssetId: finalizeData.media.id,
                url: finalizeData.media.url,
                errorMessage: undefined,
              }
            : i
        );
        itemsRef.current = updated;
        const targetItem = updated.find((i) => i.id === itemId);
        if (targetItem) updateBulkItemInStorage(targetItem);
        return updated;
      });

      // Adaptive Concurrency: reward consecutive successful uploads
      consecutiveSuccessRef.current++;
      if (consecutiveSuccessRef.current >= 3 && concurrencyLimitRef.current < 2) {
        concurrencyLimitRef.current = 2;
        setAdaptiveConcurrency(2);
      }

      activeUploadsRef.current = Math.max(0, activeUploadsRef.current - 1);
      pumpQueue();

    } catch (err: any) {
      const errorMsg = err?.message || 'Upload error';
      const nextRetry = currentRetry + 1;

      // Adaptive Concurrency: throttle down on resource or server errors
      if (errorMsg.includes('1102') || errorMsg.includes('500') || errorMsg.includes('Network') || errorMsg.includes('busy')) {
        consecutiveSuccessRef.current = 0;
        if (concurrencyLimitRef.current > 1) {
          concurrencyLimitRef.current = 1;
          setAdaptiveConcurrency(1);
        }
      }

      // Stop immediately on unrecoverable errors (quota, auth, file too big)
      if (isUnrecoverable || nextRetry > MAX_RETRIES) {
        setItems((prev) => {
          const updated = prev.map((i) =>
            i.id === itemId
              ? {
                  ...i,
                  status: 'ERROR' as const,
                  errorMessage: isUnrecoverable ? errorMsg : `${errorMsg} (Failed after ${MAX_RETRIES} retries)`,
                }
              : i
          );
          itemsRef.current = updated;
          const targetItem = updated.find((i) => i.id === itemId);
          if (targetItem) updateBulkItemInStorage(targetItem);
          return updated;
        });

        activeUploadsRef.current = Math.max(0, activeUploadsRef.current - 1);
        pumpQueue();

      } else {
        // Recoverable error: schedule retry with exponential backoff and jitter
        const jitter = Math.floor(Math.random() * 400 + 100);
        const backoffMs = Math.pow(2, nextRetry - 1) * 1000 + jitter;

        setItems((prev) => {
          const updated = prev.map((i) =>
            i.id === itemId
              ? {
                  ...i,
                  status: 'RETRYING' as const,
                  retryCount: nextRetry,
                  errorMessage: `Retrying (attempt ${nextRetry}/${MAX_RETRIES}) in ${(backoffMs / 1000).toFixed(1)}s...`,
                }
              : i
          );
          itemsRef.current = updated;
          const targetItem = updated.find((i) => i.id === itemId);
          if (targetItem) updateBulkItemInStorage(targetItem);
          return updated;
        });

        setTimeout(() => {
          setItems((prev) => {
            const updated = prev.map((i) =>
              i.id === itemId
                ? {
                    ...i,
                    status: 'UPLOADING' as const,
                  }
                : i
            );
            itemsRef.current = updated;
            return updated;
          });
          executeUpload(itemId, file, nextRetry);
        }, backoffMs);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Concurrency queue processor bounded by adaptive limit
  const pumpQueue = useCallback(() => {
    const maxLimit = concurrencyLimitRef.current;
    while (activeUploadsRef.current < maxLimit) {
      const nextItem = itemsRef.current.find((i) => i.status === 'QUEUED');
      if (!nextItem || !nextItem.file) break;

      activeUploadsRef.current++;

      itemsRef.current = itemsRef.current.map((i) =>
        i.id === nextItem.id ? { ...i, status: 'UPLOADING' as const } : i
      );

      setItems((prev) =>
        prev.map((i) => (i.id === nextItem.id ? { ...i, status: 'UPLOADING' as const } : i))
      );

      executeUpload(nextItem.id, nextItem.file, nextItem.retryCount || 0);
    }
  }, [executeUpload]);

  // Handle batch selection / drop with 50-file limit enforcement and IndexedDB persistence
  const handleBatchUpload = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    const currentCount = itemsRef.current.length;
    const availableSlots = MAX_BATCH_LIMIT - currentCount;

    if (availableSlots <= 0) {
      setBatchWarning(`Batch limit of ${MAX_BATCH_LIMIT} items reached. Please submit or clear existing items before adding more.`);
      return;
    }

    const allFiles = Array.from(fileList);
    const acceptedFiles = allFiles.slice(0, availableSlots);

    if (allFiles.length > availableSlots) {
      setBatchWarning(`Added ${availableSlots} files. Batch is capped at ${MAX_BATCH_LIMIT} items.`);
    } else {
      setBatchWarning('');
    }

    const newItems: BulkItem[] = acceptedFiles.map((file, idx) => {
      const isOversized = file.size > 100 * 1024 * 1024;
      return {
        id: `bulk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${idx}`,
        file,
        name: file.name,
        url: '',
        size: file.size,
        mimeType: file.type || 'video/mp4',
        caption: bulkMasterCaption || `Video content item #${currentCount + idx + 1}`,
        scheduledDate: startDate,
        scheduledTime: '12:00',
        selectedAccountIds: [...selectedAccountIds],
        status: isOversized ? ('ERROR' as const) : ('QUEUED' as const),
        errorMessage: isOversized ? 'File exceeds maximum supported 100 MB streaming limit' : undefined,
        progress: 0,
        retryCount: isOversized ? 3 : 0,
      };
    });

    setItems((prev) => {
      const merged = [...prev, ...newItems];
      itemsRef.current = merged;
      saveBulkItemsToStorage(merged, {
        batchId,
        bulkMasterCaption,
        startDate,
        postsPerDay,
        timezone,
        scheduleGenerated,
        selectedAccountIds,
        tiktokSettings,
      });
      return merged;
    });

    setTimeout(() => {
      pumpQueue();
    }, 50);
  };

  const handleManualRetry = (itemId: string) => {
    const item = itemsRef.current.find((i) => i.id === itemId);
    if (!item || !item.file) return;

    setItems((prev) => {
      const updated = prev.map((i) =>
        i.id === itemId
          ? {
              ...i,
              status: 'QUEUED' as const,
              progress: 0,
              retryCount: 0,
              errorMessage: undefined,
            }
          : i
      );
      itemsRef.current = updated;
      const targetItem = updated.find((i) => i.id === itemId);
      if (targetItem) updateBulkItemInStorage(targetItem);
      return updated;
    });

    setTimeout(() => {
      pumpQueue();
    }, 50);
  };

  const handleRetryAllFailed = () => {
    const failedItems = itemsRef.current.filter((i) => i.status === 'ERROR' && Boolean(i.file));
    if (failedItems.length === 0) return;

    setItems((prev) => {
      const updated = prev.map((i) => {
        if (i.status === 'ERROR' && i.file) {
          const reset = {
            ...i,
            status: 'QUEUED' as const,
            progress: 0,
            retryCount: 0,
            errorMessage: undefined,
          };
          updateBulkItemInStorage(reset);
          return reset;
        }
        return i;
      });
      itemsRef.current = updated;
      return updated;
    });

    setTimeout(() => {
      pumpQueue();
    }, 50);
  };

  const handleReattachFile = (itemId: string, file: File) => {
    setItems((prev) => {
      const updated = prev.map((i) =>
        i.id === itemId
          ? {
              ...i,
              file,
              name: file.name,
              size: file.size,
              mimeType: file.type || i.mimeType,
              status: 'QUEUED' as const,
              progress: 0,
              errorMessage: undefined,
            }
          : i
      );
      itemsRef.current = updated;
      const targetItem = updated.find((i) => i.id === itemId);
      if (targetItem) updateBulkItemInStorage(targetItem);
      return updated;
    });

    setTimeout(() => {
      pumpQueue();
    }, 50);
  };

  const handleDeleteItem = (itemId: string) => {
    const item = itemsRef.current.find((i) => i.id === itemId);
    if (item && (item.status === 'UPLOADING' || item.status === 'RETRYING')) {
      activeUploadsRef.current = Math.max(0, activeUploadsRef.current - 1);
    }

    setItems((prev) => {
      const updated = prev.filter((i) => i.id !== itemId);
      itemsRef.current = updated;
      saveBulkItemsToStorage(updated, {
        batchId,
        bulkMasterCaption,
        startDate,
        postsPerDay,
        timezone,
        scheduleGenerated,
        selectedAccountIds,
        tiktokSettings,
      });
      return updated;
    });

    setTimeout(() => {
      pumpQueue();
    }, 50);
  };

  const handleClearBatch = async () => {
    if (items.length > 0 && !window.confirm('Are you sure you want to clear the entire batch and local cache?')) {
      return;
    }
    activeUploadsRef.current = 0;
    setItems([]);
    itemsRef.current = [];
    setRestoredBanner('');
    setScheduleGenerated(false);
    setStartDate(getTodayDateKey(timezone || WORKSPACE_TIMEZONE));
    await clearBulkItemsStorage();
  };

  const handleSaveAllBulk = async () => {
    const hasUnfinished = items.some(
      (i) => i.status === 'QUEUED' || i.status === 'UPLOADING' || i.status === 'RETRYING'
    );
    if (hasUnfinished) {
      alert('Please wait for all active uploads to complete before confirming the batch.');
      return;
    }

    const uploadedItems = items.filter((i) => i.status === 'UPLOADED');
    if (uploadedItems.length === 0) {
      alert('No successfully uploaded items to schedule.');
      return;
    }

    // Filter items that are not yet marked SCHEDULED
    const itemsToSchedule = uploadedItems.filter((i) => i.scheduleStatus !== 'SCHEDULED');

    // If any items are scheduled to TikTok, enforce compliance checks
    const hasTikTokSelected = accounts.some(
      (a) => a.platform === 'TIKTOK' && itemsToSchedule.some((item) => item.selectedAccountIds.includes(a.id))
    );

    if (hasTikTokSelected) {
      if (!tiktokSettings.tiktokConsentAccepted) {
        alert('TikTok publishing consent is required before scheduling posts to TikTok. Please confirm the TikTok compliance declaration in the left panel.');
        return;
      }
      if (tiktokSettings.commercialDisclosureEnabled && !tiktokSettings.brandOrganicToggle && !tiktokSettings.brandContentToggle) {
        alert('When commercial content disclosure is enabled, please select whether you are promoting your own brand, branded content, or both.');
        return;
      }
    }

    // If all uploaded items are already confirmed SCHEDULED:
    if (itemsToSchedule.length === 0) {
      await clearBulkItemsStorage();
      setSuccessBanner(true);
      setTimeout(() => {
        router.push('/calendar');
      }, 1500);
      return;
    }

    setSaving(true);
    setScheduleErrorBanner('');
    const CHUNK_SIZE = 10;
    const totalToSchedule = itemsToSchedule.length;
    let scheduledCount = uploadedItems.length - totalToSchedule;

    try {
      for (let i = 0; i < itemsToSchedule.length; i += CHUNK_SIZE) {
        const chunk = itemsToSchedule.slice(i, i + CHUNK_SIZE);
        const chunkNum = Math.floor(i / CHUNK_SIZE) + 1;
        const totalChunks = Math.ceil(itemsToSchedule.length / CHUNK_SIZE);

        setSchedulingProgress({
          current: scheduledCount,
          total: uploadedItems.length,
          message: `Scheduling batch ${chunkNum} of ${totalChunks} (items ${i + 1}–${Math.min(i + CHUNK_SIZE, itemsToSchedule.length)} of ${itemsToSchedule.length})...`
        });

        // Mark items in this chunk as SCHEDULING
        const chunkIds = new Set(chunk.map((item) => item.id));
        setItems((prev) => {
          const updated = prev.map((item) => chunkIds.has(item.id) ? { ...item, scheduleStatus: 'SCHEDULING' as const } : item);
          itemsRef.current = updated;
          return updated;
        });

        const chunkPayload = chunk.map((item) => {
          const utcIso = zonedDateTimeToUtcIso(item.scheduledDate, item.scheduledTime, timezone);
          const isVideo = item.mimeType.startsWith('video');

          const platformSettings = accounts
            .filter((a) => item.selectedAccountIds.includes(a.id))
            .filter((a) => a.platform !== 'TIKTOK' || isVideo)
            .map((a) => {
              if (a.platform === 'TIKTOK') {
                return {
                  socialAccountId: a.id,
                  platform: a.platform,
                  customCaption: item.caption,
                  contentType: 'VIDEO',
                  visibility: tiktokSettings.visibility,
                  metadata: {
                    visibility: tiktokSettings.visibility,
                    allowComments: tiktokSettings.allowComments,
                    allowDuet: tiktokSettings.allowDuet,
                    allowStitch: tiktokSettings.allowStitch,
                    commercialDisclosureEnabled: tiktokSettings.commercialDisclosureEnabled,
                    brandOrganicToggle: tiktokSettings.brandOrganicToggle,
                    brandContentToggle: tiktokSettings.brandContentToggle,
                    tiktokConsentAccepted: tiktokSettings.tiktokConsentAccepted,
                    creatorMaxDuration: tiktokCreatorInfo?.maxVideoPostDurationSec,
                  },
                };
              }
              return {
                socialAccountId: a.id,
                platform: a.platform,
                customCaption: item.caption,
                contentType: isVideo ? 'VIDEO' : 'POST',
                visibility: 'PUBLIC',
              };
            });

          return {
            id: item.id,
            mediaAssetId: item.mediaAssetId,
            masterCaption: item.caption,
            scheduledFor: utcIso,
            timezone,
            platformSettings,
          };
        });

        const res = await fetch('/api/posts/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ batchId, items: chunkPayload }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `Failed to schedule chunk ${chunkNum}`);
        }

        const resultsMap = new Map<string, any>((data.results || []).map((r: any) => [r.itemId || r.mediaAssetId, r]));

        setItems((prev) => {
          const updated = prev.map((item) => {
            if (chunkIds.has(item.id)) {
              const resObj = resultsMap.get(item.id) || (item.mediaAssetId ? resultsMap.get(item.mediaAssetId) : undefined);
              return {
                ...item,
                scheduleStatus: 'SCHEDULED' as const,
                postId: resObj?.postId || item.postId,
              };
            }
            return item;
          });
          itemsRef.current = updated;
          return updated;
        });

        scheduledCount += chunk.length;
        setSchedulingProgress({
          current: scheduledCount,
          total: uploadedItems.length,
          message: `Scheduled ${scheduledCount} of ${uploadedItems.length} items...`
        });

        // Save progress to IndexedDB after each chunk
        await saveBulkItemsToStorage(itemsRef.current as any, {
          batchId,
          bulkMasterCaption,
          startDate,
          postsPerDay,
          timezone,
          scheduleGenerated,
          selectedAccountIds,
          tiktokSettings,
        }).catch(() => {});
      }

      // All chunks completed successfully!
      await clearBulkItemsStorage();
      setSuccessBanner(true);
      setTimeout(() => {
        router.push('/calendar');
      }, 1500);
    } catch (e: any) {
      console.error('[Bulk Scheduling Error]:', e);
      setScheduleErrorBanner(e.message || 'Failed to complete scheduling');
      setItems((prev) => {
        const updated = prev.map((item) => item.scheduleStatus === 'SCHEDULING' ? { ...item, scheduleStatus: 'FAILED' as const } : item);
        itemsRef.current = updated;
        return updated;
      });
      // Save partial progress to IndexedDB
      await saveBulkItemsToStorage(itemsRef.current as any, {
        batchId,
        bulkMasterCaption,
        startDate,
        postsPerDay,
        timezone,
        scheduleGenerated,
        selectedAccountIds,
        tiktokSettings,
      }).catch(() => {});
    } finally {
      setSaving(false);
      setSchedulingProgress(null);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.round(bytes / 1024)} KB`;
  };

  // Queue metrics
  const queuedCount = items.filter((i) => i.status === 'QUEUED').length;
  const uploadingCount = items.filter((i) => i.status === 'UPLOADING' || i.status === 'RETRYING').length;
  const retryingCount = items.filter((i) => i.status === 'RETRYING').length;
  const uploadedCount = items.filter((i) => i.status === 'UPLOADED').length;
  const errorCount = items.filter((i) => i.status === 'ERROR').length;
  const completionPercent = items.length > 0 ? Math.round((uploadedCount / items.length) * 100) : 0;

  return (
    <AppLayout title="Bulk Upload & Automatic Schedule Generator">
      <div className="max-w-[1440px] w-full mx-auto">
        <div className="mb-8">
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Batch Media Uploader & Schedule Matrix
          </h1>
          <p className="text-sm md:text-base text-slate-500 mt-1.5">
            Upload up to 50 videos (adaptive concurrency, 100 MB per file) with single-copy Cloudflare R2 storage, IndexedDB recovery, and automatic schedule matrix generation.
          </p>
        </div>

        {restoredBanner && (
          <div className="mb-6 p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-sm font-semibold flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
              <span>{restoredBanner}</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={handleClearBatch}
                className="text-red-600 hover:text-red-700 text-xs font-bold underline cursor-pointer"
              >
                Clear Batch
              </button>
              <button
                onClick={() => setRestoredBanner('')}
                className="text-blue-700 hover:text-blue-900 text-xs font-bold underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {batchWarning && (
          <div className="mb-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-sm font-semibold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>{batchWarning}</span>
            </div>
            <button
              onClick={() => setBatchWarning('')}
              className="text-amber-700 hover:text-amber-900 text-xs font-bold underline"
            >
              Dismiss
            </button>
          </div>
        )}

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
                min={getTodayDateKey(timezone || WORKSPACE_TIMEZONE)}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setScheduleGenerated(false);
                }}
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
                onChange={(e) => {
                  setTimezone(e.target.value);
                  setScheduleGenerated(false);
                }}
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
                ) : (
                  accounts.map((acc) => {
                    const isChecked = selectedAccountIds.includes(acc.id);
                    return (
                      <label
                        key={acc.id}
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs md:text-sm font-semibold transition-colors cursor-pointer ${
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
                  })
                )}
              </div>
            </div>

            {/* TikTok Direct Post Compliance Configuration Card */}
            {selectedTikTokAccount && selectedAccountIds.includes(selectedTikTokAccount.id) && (
              <div className="p-4 md:p-5 rounded-2xl bg-gradient-to-b from-slate-900 to-slate-950 text-white border border-slate-800 shadow-md space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2">
                    <PlatformIcon platform="TIKTOK" size={18} className="w-4 h-4 rounded" />
                    <span className="text-xs font-black uppercase tracking-wider text-slate-100">
                      TikTok Direct Post
                    </span>
                  </div>
                  {fetchingTikTokCreatorInfo ? (
                    <span className="text-[11px] text-slate-400 flex items-center gap-1 font-semibold">
                      <Loader2 className="w-3 h-3 animate-spin text-[#F16A21]" /> Verifying...
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                      Approved Direct Post
                    </span>
                  )}
                </div>

                {tiktokCreatorInfoError && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>{tiktokCreatorInfoError}</span>
                  </div>
                )}

                {(tiktokCreatorInfo?.creatorNickname || tiktokCreatorInfo?.creatorUsername) && (
                  <div className="text-xs text-slate-300 flex items-center justify-between">
                    <span className="text-slate-400">Account:</span>
                    <span className="font-semibold text-slate-100">
                      @{tiktokCreatorInfo.creatorNickname || tiktokCreatorInfo.creatorUsername}
                    </span>
                  </div>
                )}

                {/* Privacy Level */}
                <div>
                  <label className="block text-xs font-bold text-slate-200 mb-1.5">
                    Privacy Level (Who can view this video)
                  </label>
                  <select
                    value={tiktokSettings.visibility}
                    onChange={(e) =>
                      setTiktokSettings((prev) => ({
                        ...prev,
                        visibility: normalizeTikTokPrivacy(e.target.value),
                      }))
                    }
                    className="w-full p-2.5 text-xs bg-slate-800/90 border border-slate-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-[#F16A21]/50"
                  >
                    {(!tiktokCreatorInfo?.privacyLevelOptions || tiktokCreatorInfo.privacyLevelOptions.includes('PUBLIC_TO_EVERYONE')) && (
                      <option value="PUBLIC_TO_EVERYONE">Public to everyone</option>
                    )}
                    {(!tiktokCreatorInfo?.privacyLevelOptions || tiktokCreatorInfo.privacyLevelOptions.includes('MUTUAL_FOLLOW_FRIENDS')) && (
                      <option value="MUTUAL_FOLLOW_FRIENDS">Friends (Mutual followers)</option>
                    )}
                    {(!tiktokCreatorInfo?.privacyLevelOptions || tiktokCreatorInfo.privacyLevelOptions.includes('FOLLOWER_OF_CREATOR')) && (
                      <option value="FOLLOWER_OF_CREATOR">Followers of creator</option>
                    )}
                    {(!tiktokCreatorInfo?.privacyLevelOptions || tiktokCreatorInfo.privacyLevelOptions.includes('SELF_ONLY')) && (
                      <option value="SELF_ONLY">Only you (Private)</option>
                    )}
                  </select>
                </div>

                {/* Interaction Permissions */}
                <div>
                  <label className="block text-xs font-bold text-slate-200 mb-2">
                    Interaction Permissions
                  </label>
                  <div className="space-y-2">
                    <label className={`flex items-center gap-2 text-xs font-medium ${tiktokCreatorInfo?.commentDisabled ? 'opacity-50 cursor-not-allowed text-slate-400' : 'cursor-pointer text-slate-200'}`}>
                      <input
                        type="checkbox"
                        checked={tiktokSettings.allowComments && !tiktokCreatorInfo?.commentDisabled}
                        disabled={tiktokCreatorInfo?.commentDisabled}
                        onChange={(e) =>
                          setTiktokSettings((prev) => ({ ...prev, allowComments: e.target.checked }))
                        }
                        className="rounded border-slate-700 bg-slate-800 text-[#F16A21] w-3.5 h-3.5 accent-[#F16A21]"
                      />
                      <span>Allow Comments {tiktokCreatorInfo?.commentDisabled && '(Disabled in TikTok settings)'}</span>
                    </label>

                    <label className={`flex items-center gap-2 text-xs font-medium ${tiktokCreatorInfo?.duetDisabled ? 'opacity-50 cursor-not-allowed text-slate-400' : 'cursor-pointer text-slate-200'}`}>
                      <input
                        type="checkbox"
                        checked={tiktokSettings.allowDuet && !tiktokCreatorInfo?.duetDisabled}
                        disabled={tiktokCreatorInfo?.duetDisabled}
                        onChange={(e) =>
                          setTiktokSettings((prev) => ({ ...prev, allowDuet: e.target.checked }))
                        }
                        className="rounded border-slate-700 bg-slate-800 text-[#F16A21] w-3.5 h-3.5 accent-[#F16A21]"
                      />
                      <span>Allow Duet {tiktokCreatorInfo?.duetDisabled && '(Disabled in TikTok settings)'}</span>
                    </label>

                    <label className={`flex items-center gap-2 text-xs font-medium ${tiktokCreatorInfo?.stitchDisabled ? 'opacity-50 cursor-not-allowed text-slate-400' : 'cursor-pointer text-slate-200'}`}>
                      <input
                        type="checkbox"
                        checked={tiktokSettings.allowStitch && !tiktokCreatorInfo?.stitchDisabled}
                        disabled={tiktokCreatorInfo?.stitchDisabled}
                        onChange={(e) =>
                          setTiktokSettings((prev) => ({ ...prev, allowStitch: e.target.checked }))
                        }
                        className="rounded border-slate-700 bg-slate-800 text-[#F16A21] w-3.5 h-3.5 accent-[#F16A21]"
                      />
                      <span>Allow Stitch {tiktokCreatorInfo?.stitchDisabled && '(Disabled in TikTok settings)'}</span>
                    </label>
                  </div>
                </div>

                {/* Commercial Content Disclosure */}
                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <label className="flex items-center justify-between text-xs font-bold text-slate-200 cursor-pointer">
                    <span>Commercial Content Disclosure</span>
                    <input
                      type="checkbox"
                      checked={tiktokSettings.commercialDisclosureEnabled}
                      onChange={(e) =>
                        setTiktokSettings((prev) => ({
                          ...prev,
                          commercialDisclosureEnabled: e.target.checked,
                          brandOrganicToggle: e.target.checked ? prev.brandOrganicToggle : false,
                          brandContentToggle: e.target.checked ? prev.brandContentToggle : false,
                        }))
                      }
                      className="rounded border-slate-700 bg-slate-800 text-[#F16A21] w-3.5 h-3.5 accent-[#F16A21]"
                    />
                  </label>

                  {tiktokSettings.commercialDisclosureEnabled && (
                    <div className="pl-3 space-y-1.5 pt-1 border-l-2 border-[#F16A21]/50 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                        <input
                          type="checkbox"
                          checked={tiktokSettings.brandOrganicToggle}
                          onChange={(e) =>
                            setTiktokSettings((prev) => ({ ...prev, brandOrganicToggle: e.target.checked }))
                          }
                          className="rounded border-slate-700 bg-slate-800 text-[#F16A21] w-3 h-3 accent-[#F16A21]"
                        />
                        <span>Your brand (promoting your own business)</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                        <input
                          type="checkbox"
                          checked={tiktokSettings.brandContentToggle}
                          onChange={(e) =>
                            setTiktokSettings((prev) => ({ ...prev, brandContentToggle: e.target.checked }))
                          }
                          className="rounded border-slate-700 bg-slate-800 text-[#F16A21] w-3 h-3 accent-[#F16A21]"
                        />
                        <span>Branded content (paid partnership)</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Mandatory Publishing Consent Declaration */}
                <div className="pt-2 border-t border-slate-800">
                  <label className="flex items-start gap-2.5 cursor-pointer text-xs leading-relaxed text-slate-300">
                    <input
                      type="checkbox"
                      checked={tiktokSettings.tiktokConsentAccepted}
                      onChange={(e) =>
                        setTiktokSettings((prev) => ({ ...prev, tiktokConsentAccepted: e.target.checked }))
                      }
                      className="mt-0.5 rounded border-slate-700 bg-slate-800 text-[#F16A21] w-3.5 h-3.5 accent-[#F16A21] shrink-0"
                    />
                    <span>
                      I declare that I have the right to share this content and agree to TikTok&apos;s{' '}
                      <a
                        href={TIKTOK_POLICY_URLS.musicUsageConfirmation}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#F16A21] underline hover:text-[#FF8C4B]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        Music Usage Confirmation
                      </a>
                      {tiktokSettings.commercialDisclosureEnabled && tiktokSettings.brandContentToggle && (
                        <>
                          {' '}and{' '}
                          <a
                            href={TIKTOK_POLICY_URLS.brandedContentPolicy}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#F16A21] underline hover:text-[#FF8C4B]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            Branded Content Policy
                          </a>
                        </>
                      )}
                      .
                    </span>
                  </label>
                </div>

                <div className="text-[11px] text-slate-400 bg-slate-800/40 p-2.5 rounded-xl border border-slate-800 flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    TikTok Direct Post requires video. Any images in this bulk batch will automatically skip TikTok and schedule for other selected platforms.
                  </span>
                </div>
              </div>
            )}

            {generateError && (
              <div className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 p-3 rounded-xl">
                {generateError}
              </div>
            )}

            <button
              onClick={handleGenerateSchedule}
              className="w-full mt-3 py-3 px-5 rounded-2xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold shadow-lg shadow-orange-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>Generate Schedule Matrix</span>
            </button>
          </div>

          {/* Right: Master Caption & Multi-Dropzone (2 Cols) */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <h3 className="text-sm md:text-base font-bold text-slate-900 uppercase tracking-wider">
                  Bulk Master Caption
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAiVideoModalOpen(true)}
                  disabled={items.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#F16A21] to-[#FF8C4B] hover:from-[#E05910] hover:to-[#F16A21] text-white text-xs font-bold shadow-xs hover:shadow-md transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Generate unique AI captions for every uploaded video independently"
                >
                  <Sparkles className="w-3.5 h-3.5 text-white" />
                  <span>Generate AI Captions for All Videos</span>
                </button>
              </div>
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
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-bold text-[#F16A21] border border-slate-200 transition-colors cursor-pointer"
                >
                  Apply to List
                </button>
              </div>
            </div>

            {/* Multi-Dropzone */}
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleBatchUpload(e.dataTransfer.files);
              }}
              className={`cursor-pointer border-2 border-dashed rounded-[32px] p-10 text-center transition-all group shadow-xs ${
                isDragging
                  ? 'border-[#F16A21] bg-[#FFF4EE]/60 scale-[1.01]'
                  : 'border-slate-300 hover:border-[#F16A21] bg-slate-50/60 hover:bg-[#FFF4EE]/30'
              }`}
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
                Drop batch video & image files here (up to 50 items)
              </p>
              <p className="text-xs md:text-sm text-slate-500 mt-1.5">
                Supports MP4, MOV, JPG, PNG up to 100 MB per file • Auto-managed adaptive queue
              </p>
            </div>
          </div>
        </div>

        {/* Generated Content Batch List */}
        <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs">
          {/* Overall Batch Progress Header */}
          {items.length > 0 && (
            <div className="mb-6 p-5 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Overall Batch Progress:
                  </span>
                  <span className="text-sm font-black text-slate-900">
                    {uploadedCount} / {items.length} completed ({completionPercent}%)
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
                  <span className="bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                    Adaptive Concurrency: <strong className="text-slate-800">{adaptiveConcurrency}x</strong>
                  </span>
                  <button
                    onClick={handleClearBatch}
                    className="text-red-600 hover:text-red-700 font-bold underline cursor-pointer"
                  >
                    Clear Batch
                  </button>
                </div>
              </div>
              <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden">
                <div
                  className="bg-emerald-500 h-3 rounded-full transition-all duration-300"
                  style={{ width: `${completionPercent}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 pb-4 border-b border-slate-200 gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-3">
                <Layers className="w-5 h-5 text-[#F16A21]" />
                <h3 className="text-lg md:text-xl font-bold text-slate-900">
                  Queued Content Items ({items.length} / {MAX_BATCH_LIMIT})
                </h3>
              </div>

              {/* Queue Concurrency Status Badges */}
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold border border-slate-200">
                  Total: {items.length}
                </span>
                {queuedCount > 0 && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold border border-amber-200 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Queued: {queuedCount}
                  </span>
                )}
                {uploadingCount > 0 && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold border border-blue-200 flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Uploading: {uploadingCount} (max {adaptiveConcurrency})
                  </span>
                )}
                {retryingCount > 0 && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold border border-amber-200 flex items-center gap-1">
                    <RotateCcw className="w-3 h-3 animate-spin" /> Retrying: {retryingCount}
                  </span>
                )}
                {uploadedCount > 0 && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Ready: {uploadedCount}
                  </span>
                )}
                {errorCount > 0 && (
                  <button
                    onClick={handleRetryAllFailed}
                    className="text-xs px-2.5 py-0.5 rounded-full bg-red-50 hover:bg-red-100 text-red-700 font-bold border border-red-200 flex items-center gap-1 transition-colors cursor-pointer"
                    title="Click to retry all failed uploads"
                  >
                    <RotateCcw className="w-3 h-3" /> Failed: {errorCount} (Retry All)
                  </button>
                )}
              </div>

              {scheduleGenerated && items.length > 0 && (
                <div className="text-sm font-semibold text-slate-500 mt-1">
                  {items.length} videos • {postsPerDay} posts/day • {Math.ceil(items.length / postsPerDay)} publishing days<br />
                  Starts {items[0]?.scheduledDate} • Timezone: {timezone}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {errorCount > 0 && (
                <button
                  onClick={handleRetryAllFailed}
                  className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold shadow-lg shadow-red-500/20 transition-all cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retry All Failed ({errorCount})</span>
                </button>
              )}

              <button
                onClick={handleSaveAllBulk}
                disabled={
                  saving ||
                  items.length === 0 ||
                  !scheduleGenerated ||
                  items.some((i) => i.status === 'QUEUED' || i.status === 'UPLOADING' || i.status === 'RETRYING')
                }
                className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-black shadow-lg shadow-orange-500/25 transition-all disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>{schedulingProgress?.message || 'Scheduling posts in safe chunks...'}</span>
                  </div>
                ) : (
                  <>
                    <Calendar className="w-4 h-4" />
                    <span>
                      {items.some((i) => i.scheduleStatus === 'SCHEDULED') && items.some((i) => i.scheduleStatus !== 'SCHEDULED' && i.status === 'UPLOADED')
                        ? `Resume Scheduling (${items.filter((i) => i.status === 'UPLOADED' && i.scheduleStatus !== 'SCHEDULED').length} remaining)`
                        : `Confirm & Schedule All (${uploadedCount})`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {scheduleErrorBanner && (
            <div className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
                <span className="text-sm font-semibold">{scheduleErrorBanner}</span>
              </div>
              <button
                onClick={() => setScheduleErrorBanner('')}
                className="text-xs font-bold text-red-700 hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {items.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              No items in queue. Drag & drop files or click above to add up to 50 videos.
            </div>
          ) : (
            <div className="space-y-4">
              {items.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-5 transition-all"
                >
                  <div className="flex items-center gap-4 overflow-hidden w-full md:w-auto flex-1">
                    <span className="w-7 text-center text-sm font-black text-slate-400 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>

                    {/* Thumbnail / Media Preview */}
                    <div className="w-16 h-16 rounded-xl bg-white overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center shadow-xs relative">
                      {item.status === 'UPLOADED' && item.url ? (
                        item.mimeType.startsWith('video') ? (
                          <video src={item.url} className="w-full h-full object-cover" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.url} alt="" className="w-full h-full object-cover" />
                        )
                      ) : item.status === 'UPLOADING' ? (
                        <div className="flex flex-col items-center justify-center text-[#F16A21]">
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span className="text-[10px] font-bold mt-0.5">{item.progress}%</span>
                        </div>
                      ) : item.status === 'RETRYING' ? (
                        <div className="flex flex-col items-center justify-center text-amber-600">
                          <RotateCcw className="w-5 h-5 animate-spin" />
                          <span className="text-[9px] font-bold mt-0.5">#{item.retryCount}</span>
                        </div>
                      ) : item.status === 'ERROR' ? (
                        <AlertCircle className="w-6 h-6 text-red-500" />
                      ) : (
                        <Clock className="w-5 h-5 text-slate-300" />
                      )}
                    </div>

                    {/* Metadata & Caption */}
                    <div className="overflow-hidden flex-1">
                      <div className="flex items-center gap-2 truncate">
                        <p className="text-sm md:text-base font-bold text-slate-900 truncate">{item.name}</p>
                        <span className="text-xs text-slate-400 font-semibold shrink-0">
                          ({formatFileSize(item.size)})
                        </span>
                      </div>

                      {/* Live Progress Bar for Uploading & Retrying */}
                      {(item.status === 'UPLOADING' || item.status === 'RETRYING') && (
                        <div className="w-full mt-2">
                          <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                            <div
                              className={`h-2 rounded-full transition-all duration-300 ${
                                item.status === 'RETRYING' ? 'bg-amber-500' : 'bg-[#F16A21]'
                              }`}
                              style={{ width: `${item.progress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Status Feedback & Error Banners */}
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        {item.status === 'QUEUED' && (
                          <span className="text-[11px] font-bold text-slate-500 bg-slate-200/80 px-2 py-0.5 rounded-md">
                            Waiting in Queue
                          </span>
                        )}
                        {item.status === 'UPLOADING' && (
                          <span className="text-[11px] font-bold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded-md">
                            Uploading to R2 ({item.progress}%)
                          </span>
                        )}
                        {item.status === 'RETRYING' && (
                          <span className="text-[11px] font-bold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-md">
                            {item.errorMessage || `Retrying upload (${item.retryCount}/${MAX_RETRIES})...`}
                          </span>
                        )}
                        {item.status === 'UPLOADED' && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> R2 Uploaded
                            </span>
                            {item.scheduleStatus === 'SCHEDULED' && (
                              <span className="text-[11px] font-bold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-md flex items-center gap-1">
                                <Calendar className="w-3 h-3" /> Scheduled
                              </span>
                            )}
                            {item.scheduleStatus === 'SCHEDULING' && (
                              <span className="text-[11px] font-bold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-md flex items-center gap-1">
                                <Loader2 className="w-3 h-3 animate-spin" /> Scheduling...
                              </span>
                            )}
                            {item.scheduleStatus === 'FAILED' && (
                              <span className="text-[11px] font-bold text-red-700 bg-red-100/80 px-2 py-0.5 rounded-md flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" /> Schedule Failed
                              </span>
                            )}
                          </div>
                        )}
                        {item.status === 'ERROR' && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-bold text-red-700 bg-red-100/80 px-2 py-0.5 rounded-md">
                              {item.errorMessage || 'Upload failed'}
                            </span>
                            {item.file ? (
                              <button
                                onClick={() => handleManualRetry(item.id)}
                                className="text-xs font-bold text-[#F16A21] hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" /> Retry
                              </button>
                            ) : (
                              <label className="text-xs font-bold text-[#F16A21] hover:underline flex items-center gap-1 cursor-pointer">
                                <input
                                  type="file"
                                  className="hidden"
                                  accept="video/*,image/*"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handleReattachFile(item.id, f);
                                  }}
                                />
                                <Upload className="w-3 h-3" /> Re-select File
                              </label>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-2">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Caption</span>
                        {item.mimeType.startsWith('video') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedVideoItem(item);
                              setIsAiVideoModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F16A21] hover:text-[#D95610] cursor-pointer"
                            title="Generate/edit AI caption for this video"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>AI Caption</span>
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={item.caption}
                        onChange={(e) => {
                          const val = e.target.value;
                          setItems((prev) => {
                            const updated = prev.map((i) => (i.id === item.id ? { ...i, caption: val } : i));
                            itemsRef.current = updated;
                            const target = updated.find((i) => i.id === item.id);
                            if (target) updateBulkItemInStorage(target);
                            return updated;
                          });
                        }}
                        className="w-full text-xs md:text-sm mt-2 p-1 bg-transparent border-b border-slate-300 text-slate-800 focus:outline-none focus:border-[#F16A21]"
                        placeholder="Caption..."
                      />

                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        {accounts
                          .filter((a) => item.selectedAccountIds.includes(a.id))
                          .map((a) => {
                            const isTikTokSkipped = a.platform === 'TIKTOK' && !item.mimeType.startsWith('video');
                            return (
                              <div key={a.id} className="relative group flex items-center gap-1">
                                <PlatformIcon
                                  platform={a.platform}
                                  size={16}
                                  className={`w-4 h-4 rounded ${isTikTokSkipped ? 'opacity-40 grayscale' : ''}`}
                                />
                                {isTikTokSkipped && (
                                  <span className="text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded font-semibold border border-amber-200">
                                    Video only (skipped)
                                  </span>
                                )}
                              </div>
                            );
                          })}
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
                        onClick={() => handleDeleteItem(item.id)}
                        className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        title="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <AiVideoCaptionModal
        isOpen={isAiVideoModalOpen}
        onClose={() => { setIsAiVideoModalOpen(false); setSelectedVideoItem(null); }}
        initialPlatform={accounts.length > 0 && accounts[0]?.platform ? accounts[0].platform : 'INSTAGRAM'}
        initialVideos={(selectedVideoItem ? [selectedVideoItem] : items).map((i) => ({
          id: i.id,
          file: i.file,
          mediaAssetId: i.mediaAssetId,
          videoUrl: i.url,
          name: i.name,
          size: i.size,
          mimeType: i.mimeType,
          thumbnailUrl: i.thumbnailUrl,
        }))}
        onApplyToItem={({ item, content: aiResult }) => {
          setItems((prev) => {
            const combined = `${aiResult.caption}\n\n${aiResult.hashtags.join(' ')}`.trim();
            const updated = prev.map((i) => (i.id === item.id ? { ...i, caption: combined } : i));
            itemsRef.current = updated;
            const target = updated.find((i) => i.id === item.id);
            if (target) updateBulkItemInStorage(target);
            return updated;
          });
        }}
        onApplyToAll={(results: AiVideoCaptionResultPayload[]) => {
          setItems((prev) => {
            const resultMap = new Map(results.map((r) => [r.item.id, r.content]));
            const updated = prev.map((item) => {
              const matched = resultMap.get(item.id);
              if (matched) {
                const combined = `${matched.caption}\n\n${matched.hashtags.join(' ')}`.trim();
                return {
                  ...item,
                  caption: combined,
                };
              }
              return item;
            });
            itemsRef.current = updated;
            saveBulkItemsToStorage(updated, {
              batchId,
              bulkMasterCaption,
              startDate,
              postsPerDay,
              timezone,
              scheduleGenerated,
              selectedAccountIds,
            });
            return updated;
          });
        }}
      />
    </AppLayout>
  );
}
