'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import {
  TIMEZONE_OPTIONS,
  WORKSPACE_TIMEZONE,
  formatDateKeyForDisplay,
  formatTimeInputForDisplay,
  formatTimeInputInTimeZone,
  getDateKeyInTimeZone,
  getTimezoneLabel,
  getTodayDateKey,
  zonedDateTimeToUtcIso,
} from '@/lib/timezone';
import { SUPPORTED_PLATFORM_IDS } from '@/lib/platforms';
import {
  type TikTokCreatorInfo,
  TIKTOK_MAX_TITLE_LENGTH,
  TIKTOK_POLICY_URLS,
  getTikTokPrivacyLabel,
  getTikTokTitleLength,
  getTikTokCommercialBadgeLabel,
  normalizeTikTokPrivacy,
  validateTikTokDirectPostCompliance,
} from '@/lib/tiktok-compliance';
import {
  ArrowLeft,
  Upload,
  Image as ImageIcon,
  X,
  RefreshCw,
  RotateCcw,
  Copy,
  Clock,
  Send,
  Save,
  Check,
  AlertCircle,
  Eye,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { AiCaptionModal, AiInsertPayload } from '@/components/ai/AiCaptionModal';
import { AiVideoCaptionModal } from '@/components/ai/AiVideoCaptionModal';

interface SocialAccount {
  id: string;
  platform: string;
  name: string;
  username: string;
  profileImageUrl?: string;
  status: string;
  isMock: boolean;
}

interface PlatformSettingsState {
  caption: string;
  hashtags: string;
  contentType: string;
  visibility: string;
  allowComments: boolean;
  hideLikes: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  linkUrl: string;
  boardName?: string;
  youtubeTitle: string;
  categoryId: string;
  audience: string;
  youtubeTitleManualOverride?: boolean;
  youtubeDescManualOverride?: boolean;
  commercialDisclosureEnabled?: boolean;
  brandOrganicToggle?: boolean;
  brandContentToggle?: boolean;
  tiktokConsentAccepted?: boolean;
}

interface MediaFileState {
  id: string;
  url: string;
  thumbnailUrl?: string;
  name: string;
  size: number;
  mimeType: string;
  duration?: number | null;
  file?: File;
}

interface ComposerDraftState {
  selectedAccountIds: string[];
  masterCaption: string;
  syncCaptions: boolean;
  platformSettings: Record<string, PlatformSettingsState>;
  mediaFile: MediaFileState | null;
  activeTab: string;
  previewPlatform: string;
  scheduledDate: string;
  scheduledTime: string;
  timezone: string;
}

interface EditablePostResponse {
  id: string;
  masterCaption: string;
  scheduledFor: string | null;
  timezone: string | null;
  mediaAsset?: {
    id: string;
    url: string;
    thumbnailUrl?: string | null;
    originalName: string;
    size: number;
    mimeType: string;
    duration?: number | null;
  } | null;
  platformPosts: Array<{
    id: string;
    socialAccountId: string;
    platform: string;
    customCaption?: string | null;
    hashtags?: string | null;
    contentType?: string | null;
    visibility?: string | null;
    metadata?: string | null;
  }>;
}

const COMPOSER_DRAFT_KEY = 'smos:create-post-composer';

const DEFAULT_PLATFORM_SETTINGS: Record<string, PlatformSettingsState> = {
  INSTAGRAM: {
    caption: '',
    hashtags: '#viral #trending #content',
    contentType: 'POST',
    visibility: 'PUBLIC',
    allowComments: true,
    hideLikes: false,
    allowDuet: true,
    allowStitch: true,
    linkUrl: '',
    youtubeTitle: '',
    categoryId: '22',
    audience: 'PUBLIC',
  },
  FACEBOOK: {
    caption: '',
    hashtags: '',
    contentType: 'POST',
    visibility: 'PUBLIC',
    allowComments: true,
    hideLikes: false,
    allowDuet: true,
    allowStitch: true,
    linkUrl: '',
    youtubeTitle: '',
    categoryId: '22',
    audience: 'PUBLIC',
  },
  TIKTOK: {
    caption: '',
    hashtags: '#fyp #trending #viral',
    contentType: 'VIDEO',
    visibility: '',
    allowComments: false,
    hideLikes: false,
    allowDuet: false,
    allowStitch: false,
    linkUrl: '',
    youtubeTitle: '',
    categoryId: '22',
    audience: 'PUBLIC',
    commercialDisclosureEnabled: false,
    brandOrganicToggle: false,
    brandContentToggle: false,
    tiktokConsentAccepted: false,
  },
  LINKEDIN: {
    caption: '',
    hashtags: '#business #growth #leadership',
    contentType: 'POST',
    visibility: 'PUBLIC',
    allowComments: true,
    hideLikes: false,
    allowDuet: true,
    allowStitch: true,
    linkUrl: '',
    youtubeTitle: '',
    categoryId: '22',
    audience: 'PUBLIC',
  },
  YOUTUBE: {
    caption: '',
    hashtags: '#shorts #viral #video',
    contentType: 'VIDEO',
    visibility: 'PUBLIC',
    allowComments: true,
    hideLikes: false,
    allowDuet: true,
    allowStitch: true,
    linkUrl: '',
    youtubeTitle: 'Exclusive Product Showcase 2026',
    categoryId: '22',
    audience: 'PUBLIC',
  },
  X: {
    caption: '',
    hashtags: '',
    contentType: 'POST',
    visibility: 'PUBLIC',
    allowComments: true,
    hideLikes: false,
    allowDuet: true,
    allowStitch: true,
    linkUrl: '',
    youtubeTitle: '',
    categoryId: '22',
    audience: 'PUBLIC',
  },
  PINTEREST: {
    caption: '',
    hashtags: '',
    contentType: 'PIN',
    visibility: 'PUBLIC',
    allowComments: true,
    hideLikes: false,
    allowDuet: true,
    allowStitch: true,
    linkUrl: '',
    boardName: '',
    youtubeTitle: '',
    categoryId: '22',
    audience: 'PUBLIC',
  },
  SNAPCHAT: {
    caption: '',
    hashtags: '',
    contentType: 'STORY',
    visibility: 'PUBLIC',
    allowComments: true,
    hideLikes: false,
    allowDuet: true,
    allowStitch: true,
    linkUrl: '',
    youtubeTitle: '',
    categoryId: '22',
    audience: 'PUBLIC',
  },
};

const createDefaultPlatformSettings = () =>
  Object.fromEntries(
    Object.entries(DEFAULT_PLATFORM_SETTINGS).map(([platform, settings]) => [
      platform,
      { ...settings },
    ])
  ) as Record<string, PlatformSettingsState>;

const mergePlatformSettings = (settings?: Record<string, Partial<PlatformSettingsState>>) => {
  const defaults = createDefaultPlatformSettings();

  Object.entries(settings || {}).forEach(([platform, value]) => {
    defaults[platform] = {
      ...(defaults[platform] || DEFAULT_PLATFORM_SETTINGS[platform]),
      ...value,
    } as PlatformSettingsState;
  });

  return defaults;
};

export default function CreatePostPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scheduleDateInputRef = useRef<HTMLInputElement>(null);
  const scheduleTimeInputRef = useRef<HTMLInputElement>(null);

  // Data states
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);

  // Content states
  const [masterCaption, setMasterCaption] = useState('');
  const [syncCaptions, setSyncCaptions] = useState(true);
  const [platformSettings, setPlatformSettings] = useState<Record<string, PlatformSettingsState>>(
    createDefaultPlatformSettings
  );

  // Media state
  const [mediaFile, setMediaFile] = useState<MediaFileState | null>(null);
  const [uploading, setUploading] = useState(false);

  // UI tabs & views
  const [activeTab, setActiveTab] = useState<string>('ALL');
  const [pinterestBoards, setPinterestBoards] = useState<any[]>([]);
  const [fetchingBoards, setFetchingBoards] = useState(false);
  const [tiktokCreatorInfo, setTiktokCreatorInfo] = useState<TikTokCreatorInfo | null>(null);
  const [fetchingTikTokCreatorInfo, setFetchingTikTokCreatorInfo] = useState(false);
  const [tiktokCreatorInfoError, setTiktokCreatorInfoError] = useState('');
  const [previewPlatform, setPreviewPlatform] = useState<string>('INSTAGRAM');

  // Modals
  const [showSyncWarningModal, setShowSyncWarningModal] = useState(false);
  const [showPublishConfirmModal, setShowPublishConfirmModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleStep, setScheduleStep] = useState<'FORM' | 'CONFIRM'>('FORM');
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [isAiVideoModalOpen, setIsAiVideoModalOpen] = useState(false);
  const [aiModalPlatform, setAiModalPlatform] = useState<string>('INSTAGRAM');
  const [aiModalTarget, setAiModalTarget] = useState<'master' | string>('master');

  // Scheduling inputs
  const [scheduledDate, setScheduledDate] = useState(() => getTodayDateKey(WORKSPACE_TIMEZONE));
  const [scheduledTime, setScheduledTime] = useState('');
  const [timezone, setTimezone] = useState(WORKSPACE_TIMEZONE);

  // Actions loading & status
  const [publishing, setPublishing] = useState(false);
  const [publishSuccess, setPublishSuccess] = useState<any>(null);
  const [isRefreshingLiveStatus, setIsRefreshingLiveStatus] = useState(false);
  const resultBannerRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledResultIdRef = useRef<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [errorSource, setErrorSource] = useState('');

  const setDiagnosticError = (msg: string, source: string) => {
    console.error('[CREATE_POST_ERROR_SOURCE]', { source, message: msg });
    setErrorMessage(msg);
    setErrorSource(source);
  };

  const fetchWithDiagnostics = async (name: string, endpoint: string, options: RequestInit = {}) => {
    console.log('[CREATE_POST_FETCH_START]', { name, method: options.method || 'GET', endpoint });
    try {
      const res = await fetch(endpoint, options);
      console.log('[CREATE_POST_FETCH_END]', { name, status: res.status, ok: res.ok });
      return res;
    } catch (err: any) {
      console.error('[CREATE_POST_FETCH_ERROR]', { name, errorName: err.name, errorMessage: err.message });
      throw err;
    }
  };

  // Add global diagnostic listeners
  useEffect(() => {
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      console.error('[CREATE_POST_UNHANDLED_REJECTION]', {
        message: event.reason?.message || String(event.reason),
        reasonName: event.reason?.name,
        stack: event.reason?.stack?.split('\n')[1]?.trim()
      });
    };
    const handleWindowError = (event: ErrorEvent) => {
      console.error('[CREATE_POST_WINDOW_ERROR]', {
        message: event.message,
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno
      });
    };
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    window.addEventListener('error', handleWindowError);
    return () => {
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      window.removeEventListener('error', handleWindowError);
    };
  }, []);

  // Smoothly auto-scroll to the publishing result banner whenever a publish result arrives
  useEffect(() => {
    if (publishSuccess && resultBannerRef.current) {
      const resultKey = publishSuccess.contentPostId || JSON.stringify(publishSuccess.overallStatus);
      if (lastScrolledResultIdRef.current === resultKey) return;
      lastScrolledResultIdRef.current = resultKey;

      const timer = setTimeout(() => {
        if (resultBannerRef.current) {
          resultBannerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });

          const rect = resultBannerRef.current.getBoundingClientRect();
          const headerOffset = 100; // 80px sticky header + 20px padding
          if (rect.top < headerOffset - 10 || rect.top > headerOffset + 60) {
            const targetY = window.scrollY + rect.top - headerOffset;
            window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
          }
        }
      }, 80);

      return () => clearTimeout(timer);
    }
  }, [publishSuccess]);

  // Auto-poll live status for asynchronously processing posts (e.g. TikTok)
  useEffect(() => {
    if (!publishSuccess || publishSuccess.overallStatus !== 'PROCESSING') return;
    const postId = publishSuccess.contentPostId;
    if (!postId) return;

    let checkCount = 0;
    const maxChecks = 30; // 30 checks x 2.5s = 75 seconds window
    const interval = setInterval(async () => {
      checkCount++;
      try {
        const res = await fetch(`/api/posts/${postId}/refresh-status`, { method: 'POST' });
        if (res.ok) {
          const cType = res.headers.get('content-type') || '';
          if (cType.includes('application/json')) {
            const data = await res.json().catch(() => ({}));
            if (data.success && data.post) {
              if (
                data.post.status === 'PUBLISHED' ||
                data.post.status === 'INBOX_DRAFT'
              ) {
                setPublishSuccess((prev: any) => ({
                  ...prev,
                  overallStatus: data.post.status,
                  platformResults: data.post.platformPosts.map((p: any) => ({
                    platformPostId: p.id,
                    platform: p.platform,
                    status: p.status,
                    statusMessage:
                      p.status === 'INBOX_DRAFT'
                        ? 'Sent to TikTok Creator Inbox (Draft upload)'
                        : p.errorMessage || (p.status === 'PUBLISHED' ? `Published live on ${p.platform}` : undefined),
                    externalPostUrl: p.externalPostUrl,
                  })),
                }));
                setMasterCaption('');
                setMediaFile(null);
                setPlatformSettings(createDefaultPlatformSettings());
                setSyncCaptions(true);
                clearInterval(interval);
              } else if (
                data.post.status === 'FAILED' ||
                data.post.status === 'PARTIALLY_FAILED'
              ) {
                setPublishSuccess((prev: any) => ({
                  ...prev,
                  overallStatus: data.post.status,
                  platformResults: data.post.platformPosts.map((p: any) => ({
                    platformPostId: p.id,
                    platform: p.platform,
                    status: p.status,
                    statusMessage: p.status === 'PUBLISHED' ? `Published live on ${p.platform}` : undefined,
                    errorMessage: p.errorMessage,
                    externalPostUrl: p.externalPostUrl,
                  })),
                }));
                clearInterval(interval);
              }
            }
          }
        }
      } catch (e) {
        console.error('[Live Status Poll Error]', e);
      }
      if (checkCount >= maxChecks) {
        clearInterval(interval);
      }
    }, 2500);

    return () => clearInterval(interval);
  }, [publishSuccess?.overallStatus, publishSuccess?.contentPostId]);

  // Manual status check handler
  const handleManualStatusCheck = async () => {
    if (!publishSuccess?.contentPostId || isRefreshingLiveStatus) return;
    setIsRefreshingLiveStatus(true);
    try {
      const res = await fetch(`/api/posts/${publishSuccess.contentPostId}/refresh-status`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.post) {
          setPublishSuccess((prev: any) => ({
            ...prev,
            overallStatus: data.post.status,
            platformResults: data.post.platformPosts.map((p: any) => ({
              platformPostId: p.id,
              platform: p.platform,
              status: p.status,
              statusMessage: data.post.status === 'PUBLISHED' ? 'Publicly published on TikTok' : (p.errorMessage || undefined),
              errorMessage: p.status === 'FAILED' ? p.errorMessage : undefined,
              externalPostUrl: p.externalPostUrl,
            })),
          }));
          if (data.post.status === 'PUBLISHED') {
            setMasterCaption('');
            setMediaFile(null);
            setPlatformSettings(createDefaultPlatformSettings());
            setSyncCaptions(true);
          }
        }
      }
    } catch (err: any) {
      console.error('[Manual Status Check Error]', err);
    } finally {
      setIsRefreshingLiveStatus(false);
    }
  };

  const [scheduleError, setScheduleError] = useState('');
  const [composerHydrated, setComposerHydrated] = useState(false);
  const [editPostId, setEditPostId] = useState<string | null>(null);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const hasStoredComposerRef = useRef(false);
  const editingPostRef = useRef(false);

  const resetComposerToBlank = (availableAccounts?: SocialAccount[]) => {
    setMasterCaption('');
    setSyncCaptions(true);
    setPlatformSettings(createDefaultPlatformSettings());
    setMediaFile(null);
    setActiveTab('ALL');
    setPreviewPlatform('INSTAGRAM');
    setScheduledDate(getTodayDateKey(WORKSPACE_TIMEZONE));
    setScheduledTime('');
    setTimezone(WORKSPACE_TIMEZONE);
    setPublishSuccess(null);
    setErrorMessage('');
    setScheduleError('');
    setEditPostId(null);
    setIsDuplicating(false);
    editingPostRef.current = false;
    hasStoredComposerRef.current = false;

    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(COMPOSER_DRAFT_KEY);
        window.localStorage.removeItem(COMPOSER_DRAFT_KEY);
      } catch {
        // ignore
      }
    }

    const accs = availableAccounts || accounts;
    if (accs.length > 0) {
      setSelectedAccountIds(
        accs.filter((a) => a.status === 'CONNECTED').map((a) => a.id)
      );
    }
  };

  const handleResetForm = () => {
    const hasUnsavedContent = masterCaption.trim().length > 0 || mediaFile !== null;
    if (hasUnsavedContent) {
      setShowClearConfirmModal(true);
    } else {
      resetComposerToBlank();
    }
  };

  const confirmResetForm = () => {
    setShowClearConfirmModal(false);
    resetComposerToBlank();
    if (typeof window !== 'undefined' && window.location.search) {
      router.replace('/create-post');
    }
  };

  useEffect(() => {
    const applyEditablePost = (post: EditablePostResponse) => {
      const postTimezone = post.timezone || WORKSPACE_TIMEZONE;
      const nextSettings = createDefaultPlatformSettings();

      post.platformPosts.forEach((platformPost) => {
        let metadata: Partial<PlatformSettingsState> = {};
        try {
          metadata = platformPost.metadata ? JSON.parse(platformPost.metadata) : {};
        } catch {
          metadata = {};
        }

        nextSettings[platformPost.platform] = {
          ...(nextSettings[platformPost.platform] || DEFAULT_PLATFORM_SETTINGS[platformPost.platform]),
          ...metadata,
          caption: platformPost.customCaption || post.masterCaption,
          hashtags:
            platformPost.hashtags ||
            nextSettings[platformPost.platform]?.hashtags ||
            '',
          contentType:
            platformPost.contentType ||
            nextSettings[platformPost.platform]?.contentType ||
            'POST',
          visibility:
            platformPost.visibility ??
            nextSettings[platformPost.platform]?.visibility ??
            (platformPost.platform === 'TIKTOK' ? '' : 'PUBLIC'),
        };
      });

      if (nextSettings.TIKTOK?.visibility === 'SELF_ONLY' || nextSettings.TIKTOK?.visibility === 'PRIVATE') {
        nextSettings.TIKTOK.allowComments = false;
        nextSettings.TIKTOK.allowDuet = false;
        nextSettings.TIKTOK.allowStitch = false;
      }

      const allPlatformCaptionsMatchMaster = post.platformPosts.every(
        (platformPost) =>
          !platformPost.customCaption || platformPost.customCaption === post.masterCaption
      );

      setMasterCaption(post.masterCaption);
      setSyncCaptions(allPlatformCaptionsMatchMaster);
      setPlatformSettings(nextSettings);
      setSelectedAccountIds(post.platformPosts.map((platformPost) => platformPost.socialAccountId));
      setTimezone(postTimezone);

      if (post.scheduledFor) {
        setScheduledDate(getDateKeyInTimeZone(post.scheduledFor, postTimezone));
        setScheduledTime(formatTimeInputInTimeZone(post.scheduledFor, postTimezone));
      }

      setMediaFile(
        post.mediaAsset
          ? {
              id: post.mediaAsset.id,
              url: post.mediaAsset.url,
              thumbnailUrl: post.mediaAsset.thumbnailUrl || post.mediaAsset.url,
              name: post.mediaAsset.originalName,
              size: post.mediaAsset.size,
              mimeType: post.mediaAsset.mimeType,
              duration: post.mediaAsset.duration ?? null,
            }
          : null
      );
    };

    const params = new URLSearchParams(window.location.search);
    const rawEdit = params.get('edit');
    const rawDuplicate = params.get('duplicate');

    const postIdToEdit = (rawEdit && rawEdit !== 'null' && rawEdit !== 'undefined') ? rawEdit : null;
    const duplicatePostId = (rawDuplicate && rawDuplicate !== 'null' && rawDuplicate !== 'undefined') ? rawDuplicate : null;

    if (postIdToEdit) {
      setEditPostId(postIdToEdit);
      setIsDuplicating(false);
      editingPostRef.current = true;

      fetchWithDiagnostics('EDIT_POST_FETCH', `/api/posts/${postIdToEdit}`)
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to load post for editing.');
          applyEditablePost(data.post);
        })
        .catch((err: any) => {
          setDiagnosticError(err.message || 'Failed to load post for editing.', 'EDIT_POST_FETCH');
        })
        .finally(() => {
          setComposerHydrated(true);
        });
      return;
    }

    if (duplicatePostId) {
      setEditPostId(null);
      setIsDuplicating(true);
      editingPostRef.current = false;

      fetchWithDiagnostics('DUPLICATE_POST_FETCH', `/api/posts/${duplicatePostId}`)
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to load post for duplication.');
          applyEditablePost(data.post);
        })
        .catch((err: any) => {
          setDiagnosticError(err.message || 'Failed to load post for duplication.', 'DUPLICATE_POST_FETCH');
        })
        .finally(() => {
          setComposerHydrated(true);
        });
      return;
    }

    const fromStudio = params.get('fromStudio') === 'true';
    const mediaIdParam = params.get('mediaId');

    if (fromStudio || mediaIdParam) {
      try {
        const stored = window.sessionStorage.getItem(COMPOSER_DRAFT_KEY) || window.localStorage.getItem(COMPOSER_DRAFT_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed.selectedAccountIds && Array.isArray(parsed.selectedAccountIds)) {
            setSelectedAccountIds(parsed.selectedAccountIds);
          }
          if (parsed.mediaFile) {
            setMediaFile(parsed.mediaFile);
          }
          if (parsed.masterCaption) {
            setMasterCaption(parsed.masterCaption);
          }
          if (parsed.platformSettings) {
            setPlatformSettings(parsed.platformSettings);
          }
          if (parsed.scheduledDate) {
            setScheduledDate(parsed.scheduledDate);
          }
          if (parsed.scheduledTime) {
            setScheduledTime(parsed.scheduledTime);
          }
          if (parsed.timezone) {
            setTimezone(parsed.timezone);
          }
          hasStoredComposerRef.current = true;
          setComposerHydrated(true);
          return;
        }
      } catch {
        // ignore
      }

      if (mediaIdParam) {
        fetch(`/api/media/${mediaIdParam}`)
          .then((res) => res.json())
          .then((data) => {
            if (data.success && data.media) {
              setMediaFile({
                id: data.media.id,
                url: data.media.url,
                thumbnailUrl: data.media.thumbnailUrl || data.media.url,
                name: data.media.originalName || data.media.filename,
                size: data.media.size || 0,
                mimeType: data.media.mimeType || 'image/png',
              });
            }
          })
          .catch((err) => {
            console.warn('Failed to hydrate media asset from URL param:', err);
          })
          .finally(() => {
            setComposerHydrated(true);
          });
        return;
      }
    }

    // New Post flow: always start blank and clear any stale storage
    resetComposerToBlank();
    setComposerHydrated(true);
  }, []);

  useEffect(() => {
    if (!composerHydrated || editingPostRef.current || isDuplicating) return;

    // Only persist if user has started composing non-empty content
    if (!masterCaption && !mediaFile && selectedAccountIds.length === 0) {
      try {
        window.sessionStorage.removeItem(COMPOSER_DRAFT_KEY);
      } catch {
        // ignore
      }
      return;
    }

    const draft: ComposerDraftState = {
      selectedAccountIds,
      masterCaption,
      syncCaptions,
      platformSettings,
      mediaFile,
      activeTab,
      previewPlatform,
      scheduledDate,
      scheduledTime,
      timezone,
    };

    try {
      window.sessionStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore
    }
  }, [
    activeTab,
    composerHydrated,
    isDuplicating,
    masterCaption,
    mediaFile,
    platformSettings,
    previewPlatform,
    scheduledDate,
    scheduledTime,
    selectedAccountIds,
    syncCaptions,
    timezone,
  ]);

  // Fetch connected accounts on load
  useEffect(() => {
    async function loadAccounts() {
      try {
        setLoadingAccounts(true);
        const res = await fetchWithDiagnostics('LOAD_ACCOUNTS', '/api/accounts');
        if (res.ok) {
          const data = await res.json();
          const fetchedAccounts = (data.accounts || []) as SocialAccount[];
          const validAccountIds = new Set(fetchedAccounts.map((account) => account.id));

          setAccounts(fetchedAccounts);
          setSelectedAccountIds((prev) => {
            if (!hasStoredComposerRef.current && !editingPostRef.current) {
              return fetchedAccounts
                .filter((account) => account.status === 'CONNECTED')
                .map((account) => account.id);
            }

            return Array.from(new Set(prev)).filter((accountId) => {
              const account = fetchedAccounts.find((a) => a.id === accountId);
              return account && account.status === 'CONNECTED';
            });
          });
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingAccounts(false);
      }
    }
    loadAccounts();
  }, []);

  const selectedTikTokAccount = accounts.find(
    (a) => a.platform === 'TIKTOK' && selectedAccountIds.includes(a.id)
  );

  const fetchTikTokCreatorInfo = async (accountId: string) => {
    setFetchingTikTokCreatorInfo(true);
    setTiktokCreatorInfoError('');
    try {
      const res = await fetchWithDiagnostics(
        'TIKTOK_CREATOR_INFO',
        `/api/platforms/tiktok/creator-info?accountId=${encodeURIComponent(accountId)}`
      );
      const data = await res.json().catch(() => ({}));
      const info = (data?.creatorInfo || null) as TikTokCreatorInfo | null;

      if (!res.ok || !info) {
        setTiktokCreatorInfo(null);
        setTiktokCreatorInfoError(
          data?.error || info?.errorMessage || 'Unable to fetch TikTok creator posting settings.'
        );
        return;
      }

      setTiktokCreatorInfo(info);
      if (info.canPost === false) {
        setTiktokCreatorInfoError(
          info.errorMessage || 'Your TikTok account cannot currently publish. Please try again later.'
        );
      }

      // Sync creator-level restrictions & disallow options not permitted by TikTok
      setPlatformSettings((prev) => {
        const currentTt = prev.TIKTOK || DEFAULT_PLATFORM_SETTINGS.TIKTOK;
        const normalizedVis = normalizeTikTokPrivacy(currentTt.visibility);
        const visAllowed =
          !normalizedVis ||
          !info.privacyLevelOptions?.length ||
          info.privacyLevelOptions.includes(normalizedVis);

        return {
          ...prev,
          TIKTOK: {
            ...currentTt,
            visibility: visAllowed ? normalizedVis : '',
            allowComments: info.commentDisabled ? false : currentTt.allowComments,
            allowDuet: info.duetDisabled ? false : currentTt.allowDuet,
            allowStitch: info.stitchDisabled ? false : currentTt.allowStitch,
          },
        };
      });
    } catch (err: any) {
      setTiktokCreatorInfo(null);
      setTiktokCreatorInfoError(err?.message || 'Failed to load TikTok creator settings.');
    } finally {
      setFetchingTikTokCreatorInfo(false);
    }
  };

  useEffect(() => {
    if (!selectedTikTokAccount?.id) {
      setTiktokCreatorInfo(null);
      setTiktokCreatorInfoError('');
      return;
    }
    fetchTikTokCreatorInfo(selectedTikTokAccount.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTikTokAccount?.id]);

  // Keep Live Preview synced to a selected platform (especially when TikTok-only is chosen)
  useEffect(() => {
    const selectedPlats = accounts
      .filter((a) => selectedAccountIds.includes(a.id))
      .map((a) => a.platform);
    if (selectedPlats.length > 0 && !selectedPlats.includes(previewPlatform)) {
      setPreviewPlatform(selectedPlats[0]);
    }
  }, [accounts, selectedAccountIds, previewPlatform]);

  // Handle Master Caption change with sync logic
  const handleMasterCaptionChange = (text: string) => {
    setMasterCaption(text);
    if (syncCaptions) {
      const paragraphs = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
      const autoYoutubeTitle = (paragraphs[0] || '').slice(0, 100);
      const autoYoutubeDescription = paragraphs.slice(1).join('\n\n') || '';

      setPlatformSettings((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((plat) => {
          if (plat === 'YOUTUBE') {
            next[plat] = {
              ...next[plat],
              youtubeTitle: next[plat].youtubeTitleManualOverride ? next[plat].youtubeTitle : autoYoutubeTitle,
              caption: next[plat].youtubeDescManualOverride ? next[plat].caption : autoYoutubeDescription,
            };
          } else {
            next[plat] = {
              ...next[plat],
              caption: text,
            };
          }
        });
        return next;
      });
    }
  };

  // Toggle Sync with confirmation if custom edits exist
  const handleToggleSync = () => {
    if (!syncCaptions) {
      const hasCustomEdits = Object.values(platformSettings).some(
        (s) => s.caption && s.caption !== masterCaption
      );

      if (hasCustomEdits) {
        setShowSyncWarningModal(true);
        return;
      }

      setSyncCaptions(true);
      handleMasterCaptionChange(masterCaption);
    } else {
      setSyncCaptions(false);
    }
  };

  const confirmReSync = () => {
    setSyncCaptions(true);
    setPlatformSettings((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((plat) => {
        next[plat] = {
          ...next[plat],
          caption: masterCaption,
        };
      });
      return next;
    });
    setShowSyncWarningModal(false);
  };

  const handleAiInsert = (payload: AiInsertPayload, mode: 'replace' | 'append') => {
    if (aiModalTarget === 'master') {
      const newText =
        mode === 'append' && masterCaption.trim().length > 0
          ? `${masterCaption}\n\n${payload.combinedText}`
          : payload.combinedText;
      handleMasterCaptionChange(newText);
    } else {
      const targetPlat = aiModalTarget;
      const existingCap = platformSettings[targetPlat]?.caption || '';
      const existingTags = platformSettings[targetPlat]?.hashtags || '';

      const newCap =
        mode === 'append' && existingCap.trim().length > 0
          ? `${existingCap}\n\n${payload.caption}`
          : payload.caption;

      const newTags =
        mode === 'append' && existingTags.trim().length > 0
          ? `${existingTags} ${payload.hashtagsString}`.trim()
          : payload.hashtagsString;

      updatePlatformSetting(targetPlat, 'caption', newCap);
      if (newTags) {
        updatePlatformSetting(targetPlat, 'hashtags', newTags);
      }

      if (targetPlat === 'YOUTUBE' && payload.headline) {
        const existingTitle = platformSettings.YOUTUBE?.youtubeTitle || '';
        if (mode === 'replace' || !existingTitle.trim()) {
          updatePlatformSetting('YOUTUBE', 'youtubeTitle', payload.headline.slice(0, 100));
        }
      }
    }
  };

  const updatePlatformSetting = (
    platform: string,
    key: keyof PlatformSettingsState,
    value: any
  ) => {
    setPlatformSettings((prev) => {
      const platState = { ...(prev[platform] || DEFAULT_PLATFORM_SETTINGS[platform]) };
      // @ts-ignore
      platState[key] = value;
      
      if (platform === 'YOUTUBE') {
        if (key === 'youtubeTitle') platState.youtubeTitleManualOverride = true;
        if (key === 'caption') platState.youtubeDescManualOverride = true;
      }

      if (platform === 'TIKTOK') {
        if (key === 'visibility') {
          const normalizedVis = normalizeTikTokPrivacy(String(value || ''));
          platState.visibility = normalizedVis;
          if (normalizedVis === 'SELF_ONLY') {
            platState.allowComments = false;
            platState.allowDuet = false;
            platState.allowStitch = false;
          }
          // Do NOT auto-enable comments/duet/stitch when switching away from SELF_ONLY (TikTok UX Point 2)
        }

        if (key === 'commercialDisclosureEnabled' && !value) {
          platState.brandOrganicToggle = false;
          platState.brandContentToggle = false;
        }

        if (key === 'brandContentToggle' && value) {
          if (normalizeTikTokPrivacy(platState.visibility) === 'SELF_ONLY') {
            // Branded content cannot use private (SELF_ONLY) visibility (TikTok UX Point 3)
            platState.visibility = '';
          }
        }

        if (normalizeTikTokPrivacy(platState.visibility) === 'SELF_ONLY') {
          if (key === 'allowComments' || key === 'allowDuet' || key === 'allowStitch') {
            platState[key] = false;
          }
        }
      }
      
      return {
        ...prev,
        [platform]: platState,
      };
    });
  };

  const toggleAccountSelection = (accountId: string) => {
    const targetAcc = accounts.find((a) => a.id === accountId);
    if (targetAcc && targetAcc.status !== 'CONNECTED') {
      const reason = targetAcc.status === 'EXPIRED' ? 'Token Expired' : 'Reconnect Required';
      setDiagnosticError(
        `${targetAcc.name} (@${targetAcc.username}) is currently disconnected (${reason}). Please reconnect this account in Social Accounts before selecting it.`,
        'ACCOUNT_VALIDATION'
      );
      return;
    }

    setSelectedAccountIds((prev) =>
      prev.includes(accountId)
        ? prev.filter((id) => id !== accountId)
        : Array.from(new Set([...prev, accountId]))
    );
  };

  const handleFileUpload = async (file: File) => {
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      setDiagnosticError('File is too large. Maximum size is 50 MB.', 'FORM_VALIDATION');
      return;
    }

    setUploading(true);
    setErrorMessage('');
    setErrorSource('');

    try {
      let data: any = null;
      let uploadSucceeded = false;

      // Detect MIME type with fallback to extension
      const detectedMime = (() => {
        if (file.type && file.type !== 'application/octet-stream') return file.type;
        const ext = file.name.split('.').pop()?.toLowerCase();
        if (ext === 'mp4' || ext === 'm4v') return 'video/mp4';
        if (ext === 'mov') return 'video/quicktime';
        if (ext === 'webm') return 'video/webm';
        if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
        if (ext === 'png') return 'image/png';
        if (ext === 'webp') return 'image/webp';
        if (ext === 'gif') return 'image/gif';
        return file.type || 'application/octet-stream';
      })();

      const extractedDurationSeconds: number | null = await (async () => {
        if (!detectedMime.startsWith('video/') || typeof document === 'undefined') return null;
        return await new Promise<number | null>((resolve) => {
          let settled = false;
          const finish = (val: number | null) => {
            if (settled) return;
            settled = true;
            URL.revokeObjectURL(objUrl);
            resolve(val);
          };
          const video = document.createElement('video');
          const objUrl = URL.createObjectURL(file);
          const timeoutId = window.setTimeout(() => finish(null), 3000);
          video.preload = 'metadata';
          video.onloadedmetadata = () => {
            window.clearTimeout(timeoutId);
            const dur = video.duration;
            finish(typeof dur === 'number' && isFinite(dur) && dur > 0 ? Math.round(dur * 100) / 100 : null);
          };
          video.onerror = () => {
            window.clearTimeout(timeoutId);
            finish(null);
          };
          video.src = objUrl;
        });
      })();

      // 1. Attempt direct browser-to-R2 upload via Presigned URL (faster, offloads server bandwidth)
      try {
        const presignedRes = await fetchWithDiagnostics('MEDIA_PRESIGN', '/api/upload/presigned', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, mimeType: detectedMime, size: file.size })
        });

        const presignedData = await presignedRes.json().catch(() => null);

        if (presignedRes.ok && presignedData?.uploadUrl && presignedData?.objectKey) {
          const targetMime = presignedData.mimeType || detectedMime;

          const r2Res = await fetchWithDiagnostics('MEDIA_DIRECT_UPLOAD', presignedData.uploadUrl, {
            method: 'PUT',
            body: file,
            headers: { 'Content-Type': targetMime }
          });

          if (r2Res.ok) {
            // Finalize upload and save MediaAsset
            const finalizeRes = await fetchWithDiagnostics('MEDIA_FINALIZE', '/api/upload/finalize', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                objectKey: presignedData.objectKey,
                filename: file.name,
                mimeType: targetMime,
                size: file.size,
                duration: extractedDurationSeconds,
              })
            });

            const finalizeData = await finalizeRes.json().catch(() => null);
            if (finalizeRes.ok && finalizeData?.media) {
              data = finalizeData;
              uploadSucceeded = true;
            }
          } else {
            console.warn('[Direct R2 Upload] Direct PUT returned status', r2Res.status, '- attempting server-side fallback.');
          }
        }
      } catch (directErr: any) {
        console.warn('[Direct R2 Upload] Direct browser upload bypassed or blocked (CORS/Network):', directErr?.message || directErr);
      }

      // 2. Resilient server-side R2 upload fallback via /api/upload
      // Proxies through the backend, completely immune to browser CORS restrictions
      if (!uploadSucceeded) {
        console.log('[Media Upload Fallback] Performing resilient server-side R2 upload via /api/upload...');
        const formData = new FormData();
        formData.append('file', file);
        if (extractedDurationSeconds !== null) {
          formData.append('duration', String(extractedDurationSeconds));
        }

        const serverRes = await fetchWithDiagnostics('MEDIA_SERVER_UPLOAD', '/api/upload', {
          method: 'POST',
          body: formData,
        });

        const serverData = await serverRes.json().catch(() => null);

        if (!serverRes.ok || !serverData?.media) {
          throw new Error(serverData?.error || 'Failed to upload media. Please try again.');
        }

        data = serverData;
        uploadSucceeded = true;
      }

      if (data?.media) {
        setMediaFile({
          id: data.media.id,
          url: data.media.url,
          mimeType: data.media.mimeType,
          name: data.media.originalName || data.media.filename || file.name,
          size: data.media.size || file.size,
          duration: data.media.duration ?? extractedDurationSeconds,
          file,
        });
        setErrorMessage('');
        setErrorSource('');
      } else {
        throw new Error('Media upload completed but no asset record was returned.');
      }
    } catch (err: any) {
      console.error('Upload error:', err);
      const errMsg = err.message || 'Media upload failed. Please try again.';
      setDiagnosticError(errMsg, 'MEDIA_UPLOAD');
    } finally {
      setUploading(false);
    }
  };

  const buildSelectedPlatformPayload = () =>
    accounts
      .filter((a) => selectedAccountIds.includes(a.id))
      .map((a) => {
        const platSet = platformSettings[a.platform] || DEFAULT_PLATFORM_SETTINGS[a.platform];
        const metadataPayload =
          a.platform === 'TIKTOK'
            ? {
                ...platSet,
                mediaDurationSeconds: mediaFile?.duration ?? null,
                tiktokCreatorInfoSnapshot: tiktokCreatorInfo || null,
              }
            : platSet;
        return {
          socialAccountId: a.id,
          platform: a.platform,
          customCaption: (platSet.caption !== undefined && platSet.caption !== null) ? platSet.caption : masterCaption,
          hashtags: platSet.hashtags,
          contentType: platSet.contentType,
          visibility: platSet.visibility,
          metadata: metadataPayload,
        };
      });

  const submitContentPost = async (payload: Record<string, any>) => {
    const endpoint = editPostId ? `/api/posts/${editPostId}` : '/api/posts';
    const method = editPostId ? 'PUT' : 'POST';

    const res = await fetchWithDiagnostics('PUBLISH_OR_SCHEDULE', endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        masterCaption,
        mediaAssetId: mediaFile?.id,
        platformSettings: buildSelectedPlatformPayload(),
        ...payload,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    let data: any = {};

    if (contentType.includes('application/json')) {
      data = await res.json().catch(() => ({}));
    } else {
      const rawText = await res.text().catch(() => '');
      if (!res.ok) {
        if (
          res.status === 502 ||
          res.status === 503 ||
          res.status === 504 ||
          rawText.includes('1102') ||
          rawText.toLowerCase().includes('exceeded resource')
        ) {
          throw new Error('Server temporarily exceeded resource limits (Error 1102). Your post draft is safely preserved.');
        }
        throw new Error(`Server returned HTTP ${res.status}: ${rawText.slice(0, 150)}`);
      }
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { message: rawText };
      }
    }

    if (!res.ok) throw new Error(data.error || data.message || 'Content action failed');

    return data;
  };

  const closeScheduleModal = () => {
    setShowScheduleModal(false);
    setScheduleStep('FORM');
    setScheduleError('');
  };

  const getScheduleInputValues = () => ({
    date: scheduleDateInputRef.current
      ? scheduleDateInputRef.current.value
      : scheduledDate,
    time: scheduleTimeInputRef.current
      ? scheduleTimeInputRef.current.value
      : scheduledTime,
  });

  const validatePlatformMedia = () => {
    const selectedPlatforms = accounts
      .filter((a) => selectedAccountIds.includes(a.id))
      .map((a) => a.platform);

    const hasYouTube = selectedPlatforms.includes('YOUTUBE');
    const hasTikTok = selectedPlatforms.includes('TIKTOK');

    if (hasYouTube) {
      if (!mediaFile) {
        return 'Media is required for YouTube upload. Please attach a video.';
      }
      if (mediaFile.mimeType && !mediaFile.mimeType.startsWith('video/')) {
        return 'YouTube only supports video uploads. The attached media is an image. You can use this design as a video thumbnail, or deselect YouTube to publish directly to Instagram, Facebook, LinkedIn, Pinterest, or X.';
      }
    }

    if (hasTikTok) {
      if (!mediaFile) {
        return 'Media is required for TikTok publishing. Please attach a video.';
      }
      if (mediaFile.mimeType && !mediaFile.mimeType.startsWith('video/')) {
        return 'TikTok is a video-first platform and requires a video file. Exported image designs are ideal as video covers. Please attach a video or deselect TikTok to publish directly to Instagram, Facebook, LinkedIn, Pinterest, or X.';
      }
      const ttSet = platformSettings.TIKTOK || DEFAULT_PLATFORM_SETTINGS.TIKTOK;
      const isDirectPostMode = ttSet.contentType !== 'INBOX_DRAFT';
      if (isDirectPostMode) {
        if (fetchingTikTokCreatorInfo) {
          return 'Loading TikTok creator posting settings. Please wait a moment before publishing.';
        }
        if (tiktokCreatorInfoError && !tiktokCreatorInfo?.canPost) {
          return tiktokCreatorInfoError;
        }
        const ttCompliance = validateTikTokDirectPostCompliance({
          contentType: ttSet.contentType,
          visibility: ttSet.visibility,
          caption: syncCaptions ? masterCaption : ttSet.caption,
          hashtags: ttSet.hashtags,
          metadata: ttSet,
          mediaMimeType: mediaFile.mimeType,
          mediaDurationSeconds: mediaFile.duration ?? null,
          creatorInfo: tiktokCreatorInfo,
          requireConsent: true,
          requirePrivacy: true,
          requireCreatorCanPost: true,
        });
        if (!ttCompliance.valid) {
          return ttCompliance.error || 'Please complete all required TikTok Direct Post compliance settings.';
        }
      }
    }

    return null;
  };

  const handleReviewSchedule = () => {
    setErrorMessage('');
    setScheduleError('');
    
    const mediaErr = validatePlatformMedia();
    if (mediaErr) {
      setScheduleError(mediaErr);
      return;
    }

    const scheduleValues = getScheduleInputValues();

    if (selectedAccounts.length === 0) {
      setScheduleError('Please select at least one account to schedule.');
      return;
    }

    if (!scheduleValues.date) {
      setScheduleError('Publish Date is required.');
      return;
    }

    if (!scheduleValues.time) {
      setScheduleError('Publish Time is required.');
      return;
    }

    setScheduledDate(scheduleValues.date);
    setScheduledTime(scheduleValues.time);
    setScheduleStep('CONFIRM');
  };

  const handleSaveDraft = async () => {
    if (!masterCaption && selectedAccountIds.length === 0) {
      setDiagnosticError('Please enter a caption or select accounts to save draft.', 'FORM_VALIDATION');
      return;
    }

    try {
      setPublishing(true);
      await submitContentPost({
        publishNow: false,
        status: 'DRAFT',
        scheduledFor: null,
        timezone,
      });

      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(COMPOSER_DRAFT_KEY);
          window.localStorage.removeItem(COMPOSER_DRAFT_KEY);
        } catch {
          // ignore
        }
      }

      router.push('/dashboard');
      router.refresh();
    } catch (e: any) {
      setDiagnosticError(e.message || 'Failed to save draft', 'SAVE_DRAFT');
    } finally {
      setPublishing(false);
    }
  };

  const handlePublishNow = async () => {
    if (selectedAccountIds.length === 0) {
      setDiagnosticError('Please select at least one connected account.', 'FORM_VALIDATION');
      return;
    }

    const mediaErr = validatePlatformMedia();
    if (mediaErr) {
      setDiagnosticError(mediaErr, 'FORM_VALIDATION');
      return;
    }

    setShowPublishConfirmModal(false);
    setPublishing(true);
    setErrorMessage('');

    try {
      const data = await submitContentPost({
        publishNow: true,
        status: 'PROCESSING',
        timezone,
      });

      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(COMPOSER_DRAFT_KEY);
          window.localStorage.removeItem(COMPOSER_DRAFT_KEY);
        } catch {
          // ignore
        }
      }

      setPublishSuccess(data.publishResult);

      if (
        data.publishResult?.overallStatus === 'PUBLISHED' ||
        data.publishResult?.overallStatus === 'INBOX_DRAFT' ||
        data.publishResult?.overallStatus === 'PROCESSING'
      ) {
        // Reset composer form fields upon genuine completion, draft upload, or asynchronous processing handoff.
        // The publishSuccess banner remains visible with real-time status polling.
        setMasterCaption('');
        setMediaFile(null);
        setPlatformSettings(createDefaultPlatformSettings());
        setSyncCaptions(true);
      }
    } catch (err: any) {
      setDiagnosticError(err.message || 'Error publishing post', 'PUBLISH_POST');
    } finally {
      setPublishing(false);
    }
  };

  const handleSchedulePost = async () => {
    setScheduleError('');
    const scheduleValues = getScheduleInputValues();

    if (selectedAccounts.length === 0) {
      setScheduleError('Please select at least one account to schedule.');
      return;
    }

    if (!scheduleValues.date) {
      setScheduleError('Publish Date is required.');
      return;
    }

    if (!scheduleValues.time) {
      setScheduleError('Publish Time is required.');
      return;
    }

    setPublishing(true);

    try {
      const scheduledFor = zonedDateTimeToUtcIso(scheduleValues.date, scheduleValues.time, timezone);
      await submitContentPost({
        scheduledFor,
        timezone,
        publishNow: false,
        status: 'SCHEDULED',
      });

      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(COMPOSER_DRAFT_KEY);
          window.localStorage.removeItem(COMPOSER_DRAFT_KEY);
        } catch {
          // ignore
        }
      }

      // Reset composer fields upon successful scheduling
      setMasterCaption('');
      setMediaFile(null);
      setPlatformSettings(createDefaultPlatformSettings());
      setSyncCaptions(true);

      closeScheduleModal();
      router.push(`/calendar?date=${scheduleValues.date}`);
      router.refresh();
    } catch (err: any) {
      setScheduleError(err.message || 'Failed to schedule post');
    } finally {
      setPublishing(false);
    }
  };

  const selectedAccounts = accounts.filter((a) => selectedAccountIds.includes(a.id));
  const isTikTokSelected = selectedAccounts.some((a) => a.platform === 'TIKTOK');
  const tiktokSettings = platformSettings.TIKTOK || DEFAULT_PLATFORM_SETTINGS.TIKTOK;
  const isTikTokDirectPost = isTikTokSelected && tiktokSettings.contentType !== 'INBOX_DRAFT';
  const tiktokTitleLength = getTikTokTitleLength(
    syncCaptions ? masterCaption : tiktokSettings.caption,
    tiktokSettings.hashtags
  );
  const tiktokCommercialBadge = getTikTokCommercialBadgeLabel(
    tiktokSettings.commercialDisclosureEnabled,
    tiktokSettings.brandOrganicToggle,
    tiktokSettings.brandContentToggle
  );
  const tiktokComplianceEval = isTikTokDirectPost
    ? validateTikTokDirectPostCompliance({
        contentType: tiktokSettings.contentType,
        visibility: tiktokSettings.visibility,
        caption: syncCaptions ? masterCaption : tiktokSettings.caption,
        hashtags: tiktokSettings.hashtags,
        metadata: tiktokSettings,
        mediaMimeType: mediaFile?.mimeType,
        mediaDurationSeconds: mediaFile?.duration ?? null,
        creatorInfo: tiktokCreatorInfo,
        requireConsent: true,
        requirePrivacy: true,
        requireCreatorCanPost: true,
      })
    : null;
  const tiktokDirectPostBlockReason = isTikTokDirectPost
    ? fetchingTikTokCreatorInfo
      ? 'Loading TikTok creator info...'
      : tiktokCreatorInfoError && !tiktokCreatorInfo?.canPost
      ? tiktokCreatorInfoError
      : tiktokComplianceEval && !tiktokComplianceEval.valid
      ? tiktokComplianceEval.error || 'Complete required TikTok Direct Post settings before posting.'
      : null
    : null;

  const currentPreviewPlatform = previewPlatform;
  const hasCaption = !!(platformSettings[currentPreviewPlatform]?.caption || masterCaption);
  const currentPreviewText =
    platformSettings[currentPreviewPlatform]?.caption || masterCaption || 'Your caption preview will appear here...';
  const currentPreviewHashtags = platformSettings[currentPreviewPlatform]?.hashtags || '';
  const scheduleDateLabel = scheduledDate ? formatDateKeyForDisplay(scheduledDate) : '';
  const scheduleTimeLabel = scheduledTime ? formatTimeInputForDisplay(scheduledTime) : '';
  const scheduleTimezoneLabel = getTimezoneLabel(timezone);
  const renderPlatformMediaPreview = () => (
    <div>
      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
        Media Preview
      </label>
      <div className="rounded-xl overflow-hidden bg-slate-100 border border-slate-200 aspect-video flex items-center justify-center">
        {mediaFile ? (
          mediaFile.mimeType.startsWith('video/') ? (
            <video src={mediaFile.url} controls className="w-full h-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaFile.thumbnailUrl || mediaFile.url}
              alt="Media preview"
              className="w-full h-full object-cover"
            />
          )
        ) : (
          <div className="text-center p-5">
            <ImageIcon className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-xs font-semibold text-slate-600">No media attached</p>
          </div>
        )}
      </div>
    </div>
  );

  const renderTikTokPolicyDeclaration = () => (
    <>
      {tiktokSettings.commercialDisclosureEnabled && tiktokSettings.brandContentToggle ? (
        <>
          By posting, you agree to TikTok&apos;s{' '}
          <a
            href={TIKTOK_POLICY_URLS.brandedContentPolicy}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#F16A21] font-bold underline hover:text-[#D95610]"
          >
            Branded Content Policy
          </a>{' '}
          and{' '}
          <a
            href={TIKTOK_POLICY_URLS.musicUsageConfirmation}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#F16A21] font-bold underline hover:text-[#D95610]"
          >
            Music Usage Confirmation
          </a>
          .
        </>
      ) : (
        <>
          By posting, you agree to TikTok&apos;s{' '}
          <a
            href={TIKTOK_POLICY_URLS.musicUsageConfirmation}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#F16A21] font-bold underline hover:text-[#D95610]"
          >
            Music Usage Confirmation
          </a>
          .
        </>
      )}
    </>
  );

  const renderTikTokModalSummary = () =>
    isTikTokSelected ? (
      <div className="mb-6 p-3.5 rounded-xl bg-orange-50/70 border border-orange-200 space-y-2 text-xs text-slate-700">
        <div className="font-bold text-slate-900">TikTok Direct Post Summary</div>
        {isTikTokDirectPost ? (
          <>
            <div>
              Privacy:{' '}
              <span className="font-semibold">
                {getTikTokPrivacyLabel(normalizeTikTokPrivacy(tiktokSettings.visibility))}
              </span>
              {tiktokCommercialBadge && (
                <>
                  {' '}• Disclosure: <span className="font-semibold">{tiktokCommercialBadge}</span>
                </>
              )}
            </div>
            <div>{renderTikTokPolicyDeclaration()}</div>
          </>
        ) : (
          <div>Content will be sent to your TikTok Creator Inbox as a draft.</div>
        )}
        <div className="text-orange-900 font-medium">
          Note: Uploaded TikTok videos may take a few minutes to process before appearing on your profile.
        </div>
      </div>
    ) : null;

  return (
    <AppLayout title={editPostId ? 'Edit Scheduled Post' : isDuplicating ? 'Duplicate Post' : 'Create & Schedule Post'}>
      <div className="max-w-[1440px] w-full mx-auto space-y-6">
        {/* Duplicating Post Notice */}
        {isDuplicating && (
          <div className="p-4 rounded-2xl bg-orange-50 border border-orange-200 text-orange-900 text-sm font-semibold flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2.5">
              <Copy className="w-5 h-5 text-[#F16A21] shrink-0" />
              <span>Duplicating post — content and media pre-filled. Publishing will create a brand new post.</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsDuplicating(false);
                resetComposerToBlank();
                router.replace('/create-post');
              }}
              className="text-xs font-bold text-[#F16A21] hover:text-[#D95610] underline shrink-0"
            >
              Start Blank Instead
            </button>
          </div>
        )}

        {/* Top Banner Alert / Error */}
        {errorMessage && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold flex sm:items-center justify-between shadow-xs gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              {errorSource && <div className="text-[10px] opacity-70 ml-8 font-mono text-rose-700">Source: {errorSource}</div>}
            </div>
            <button onClick={() => { setErrorMessage(''); setErrorSource(''); }} className="p-1 text-rose-700 hover:text-rose-900 shrink-0">
              <X className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Publishing Result Status Banner */}
        {publishSuccess && (
          <div
            ref={resultBannerRef}
            id="publishing-result-banner"
            className={`scroll-mt-28 p-6 rounded-3xl border shadow-sm ${
              publishSuccess.overallStatus === 'FAILED'
                ? 'bg-rose-50 border-rose-200 text-rose-950'
                : publishSuccess.overallStatus === 'PARTIALLY_FAILED'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : publishSuccess.overallStatus === 'RETRYING'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : publishSuccess.overallStatus === 'PROCESSING'
                ? 'bg-orange-50 border-orange-200 text-orange-950'
                : publishSuccess.overallStatus === 'SIMULATED'
                ? 'bg-blue-50 border-blue-200 text-blue-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-3">
              <div className="flex items-center gap-3">
                {publishSuccess.overallStatus === 'FAILED' ? (
                  <AlertCircle className="w-6 h-6 text-rose-600" />
                ) : publishSuccess.overallStatus === 'PARTIALLY_FAILED' ? (
                  <AlertCircle className="w-6 h-6 text-amber-600" />
                ) : publishSuccess.overallStatus === 'RETRYING' ? (
                  <Clock className="w-6 h-6 text-amber-600" />
                ) : publishSuccess.overallStatus === 'PROCESSING' ? (
                  <Clock className="w-6 h-6 text-[#F16A21]" />
                ) : publishSuccess.overallStatus === 'SIMULATED' ? (
                  <ShieldAlert className="w-6 h-6 text-blue-600" />
                ) : (
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                )}
                <h4 className="text-base md:text-lg font-bold">
                  {publishSuccess.overallStatus === 'FAILED'
                    ? 'Publishing Failed'
                    : publishSuccess.overallStatus === 'PARTIALLY_FAILED'
                    ? 'Publishing Partially Failed'
                    : publishSuccess.overallStatus === 'RETRYING'
                    ? 'Publishing Encountered Platform Error (Retry Scheduled)'
                    : publishSuccess.overallStatus === 'PROCESSING'
                    ? (publishSuccess.platformResults?.some((r: any) => r.status === 'INBOX_DRAFT')
                        ? 'Uploaded to Creator Inbox'
                        : 'Video Processing on Platform')
                    : publishSuccess.overallStatus === 'SIMULATED'
                    ? 'Publishing Intercepted (Simulation Mode)'
                    : 'Publishing Completed'}
                </h4>
              </div>
              <div className="flex items-center gap-3">
                {publishSuccess.overallStatus === 'PROCESSING' && (
                  <button
                    type="button"
                    onClick={handleManualStatusCheck}
                    disabled={isRefreshingLiveStatus}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-100 hover:bg-orange-200 text-[#F16A21] text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingLiveStatus ? 'animate-spin' : ''}`} />
                    <span>{isRefreshingLiveStatus ? 'Checking Status...' : 'Check Live Status'}</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setPublishSuccess(null);
                    router.push(publishSuccess.overallStatus === 'RETRYING' ? '/scheduled' : '/published');
                  }}
                  className={`text-xs md:text-sm hover:underline font-bold ${
                    publishSuccess.overallStatus === 'FAILED'
                      ? 'text-rose-700'
                      : publishSuccess.overallStatus === 'PARTIALLY_FAILED'
                      ? 'text-amber-700'
                      : publishSuccess.overallStatus === 'RETRYING'
                      ? 'text-amber-700'
                      : publishSuccess.overallStatus === 'PROCESSING'
                      ? 'text-[#F16A21]'
                      : publishSuccess.overallStatus === 'SIMULATED'
                      ? 'text-blue-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {publishSuccess.overallStatus === 'RETRYING'
                    ? 'View in Scheduled / Retrying Posts →'
                    : 'View in Published Posts →'}
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {publishSuccess.platformResults?.map((res: any) => (
                <div
                  key={res.platformPostId}
                  className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm shadow-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <PlatformIcon platform={res.platform} size={20} className="w-5 h-5 rounded" />
                    <span className="font-bold text-slate-900">{res.platform}</span>
                  </div>
                  <div className="flex flex-col sm:items-end gap-1">
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold shrink-0 ${
                        res.status === 'PUBLISHED'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : res.status === 'PROCESSING'
                          ? 'bg-orange-50 text-[#F16A21] border border-orange-200'
                          : res.status === 'INBOX_DRAFT'
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : res.status === 'RETRYING'
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : res.status === 'SIMULATED'
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {res.status === 'INBOX_DRAFT'
                        ? 'CREATOR INBOX DRAFT'
                        : res.status === 'PROCESSING'
                        ? 'PROCESSING VIDEO'
                        : res.status === 'SIMULATED'
                        ? 'SIMULATED'
                        : res.status}
                    </span>
                    {(res.statusMessage || res.errorMessage) && (
                      <span
                        className={`text-xs max-w-xl leading-relaxed ${
                          res.status === 'FAILED' ? 'text-rose-700' : 'text-slate-600'
                        }`}
                      >
                        {res.statusMessage || res.errorMessage}
                      </span>
                    )}
                    {res.externalPostUrl && (
                      <a
                        href={res.externalPostUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#F16A21] hover:underline mt-0.5"
                      >
                        <span>View Live Post</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {publishSuccess.overallStatus === 'PROCESSING' &&
              publishSuccess.platformResults?.some((r: any) => r.platform === 'TIKTOK') && (
                <p className="mt-3 text-xs font-medium text-orange-900 bg-orange-100/80 border border-orange-200 rounded-xl px-3.5 py-2.5">
                  Your TikTok video has been submitted and may take a few minutes to finish processing before it appears on your profile.
                </p>
              )}
          </div>
        )}


      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)] gap-6 lg:gap-8">
        {/* Left Composer Panel */}
        <div className="space-y-8">
          {/* STEP 1: SELECT ACCOUNTS */}
          <div className="p-6 md:p-8 rounded-3xl bg-white border border-slate-200/90 shadow-xs">
            <div className="flex md:items-center justify-between mb-5 flex-col md:flex-row gap-4">
              <div>
                <h3 className="text-sm md:text-base font-bold text-slate-900 uppercase tracking-wider flex items-center gap-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-[#F16A21] text-white text-xs font-black shadow-xs">
                    1
                  </span>
                  <span>SELECT TARGET CHANNELS</span>
                </h3>
                <p className="text-sm text-slate-500 mt-2 ml-10">Choose the social media accounts where you want to publish this post.</p>
              </div>
              <div className="flex items-center gap-3 ml-10 md:ml-0">
                <button
                  type="button"
                  onClick={handleResetForm}
                  title="Clear all inputs and start a fresh blank post"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border border-slate-200 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear Form</span>
                </button>
                {(() => {
                  const healthyAccounts = accounts.filter((a) => a.status === 'CONNECTED');
                  const allHealthySelected =
                    healthyAccounts.length > 0 &&
                    healthyAccounts.every((a) => selectedAccountIds.includes(a.id));

                  return (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedAccountIds(
                          allHealthySelected
                            ? []
                            : healthyAccounts.map((a) => a.id)
                        )
                      }
                      disabled={healthyAccounts.length === 0}
                      className="text-sm text-[#F16A21] hover:text-[#D95610] font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {allHealthySelected ? 'Deselect All' : 'Select All'}
                    </button>
                  );
                })()}
              </div>
            </div>

            {loadingAccounts ? (
              <div className="py-8 text-center text-sm text-slate-500">
                Loading connected accounts...
              </div>
            ) : accounts.length === 0 ? (
              <div className="p-6 md:p-8 rounded-3xl bg-slate-50 border border-dashed border-slate-200 text-center flex flex-col items-center">
                <p className="text-sm md:text-base text-slate-700 font-semibold mb-3">No social accounts connected yet.</p>
                <button
                  onClick={() => router.push('/accounts')}
                  className="mb-5 text-sm font-bold text-white bg-[#F16A21] hover:bg-[#D95610] px-5 py-2.5 rounded-xl shadow-xs transition-all"
                >
                  Connect Channels
                </button>
                <div className="flex items-center justify-center gap-2 opacity-50">
                  <PlatformIcon platform="INSTAGRAM" size={24} className="w-6 h-6 rounded-lg grayscale" />
                  <PlatformIcon platform="FACEBOOK" size={24} className="w-6 h-6 rounded-lg grayscale" />
                  <PlatformIcon platform="TIKTOK" size={24} className="w-6 h-6 rounded-lg grayscale" />
                  <PlatformIcon platform="YOUTUBE" size={24} className="w-6 h-6 rounded-lg grayscale" />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {accounts.map((acc) => {
                  const isHealthy = acc.status === 'CONNECTED';
                  const isSelected = selectedAccountIds.includes(acc.id);

                  return (
                    <div
                      key={acc.id}
                      data-account-card="true"
                      data-account-platform={acc.platform}
                      data-account-id={acc.id}
                      data-account-status={acc.status}
                      onClick={() => toggleAccountSelection(acc.id)}
                      className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-3.5 ${
                        !isHealthy
                          ? 'bg-slate-50/70 border-dashed border-amber-300 opacity-80 cursor-not-allowed'
                          : isSelected
                          ? 'cursor-pointer bg-[#FFF4EE] border-[#F16A21] shadow-xs'
                          : 'cursor-pointer bg-slate-50/80 border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-3.5 overflow-hidden">
                        <input
                          type="checkbox"
                          checked={isHealthy && isSelected}
                          disabled={!isHealthy}
                          onChange={() => {}}
                          className="rounded-md border-slate-300 bg-white text-[#F16A21] focus:ring-[#F16A21] w-5 h-5 cursor-pointer accent-[#F16A21] disabled:opacity-40 disabled:cursor-not-allowed"
                        />
                        <PlatformIcon platform={acc.platform} size={24} className="w-6 h-6 rounded-lg shrink-0" />
                        <div className="overflow-hidden">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {acc.name}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            @{acc.username}
                          </p>
                        </div>
                      </div>

                      {!isHealthy && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 bg-amber-100 text-amber-800 border border-amber-300">
                          {acc.status === 'EXPIRED' ? 'Expired' : 'Reconnect'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* STEP 2: MEDIA UPLOAD */}
          <div className="p-6 md:p-8 rounded-3xl bg-white border border-slate-200/90 shadow-xs">
            <div className="mb-5">
              <h3 className="text-sm md:text-base font-bold text-slate-900 uppercase tracking-wider flex items-center gap-3">
                <span className="flex items-center justify-center w-7 h-7 rounded-full bg-[#F16A21] text-white text-xs font-black shadow-xs">
                  2
                </span>
                <span>UPLOAD MEDIA</span>
              </h3>
              <p className="text-sm text-slate-500 mt-2 ml-10">Add photos or videos to your post.</p>
            </div>

            {!mediaFile ? (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files?.[0]) {
                    handleFileUpload(e.dataTransfer.files[0]);
                  }
                }}
                onClick={() => fileInputRef.current?.click()}
                className="cursor-pointer border-2 border-dashed border-slate-300 hover:border-[#F16A21] rounded-3xl p-10 text-center bg-slate-50/60 hover:bg-[#FFF4EE]/30 transition-all group"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
                  onChange={(e) => {
                    if (e.target.files?.[0]) handleFileUpload(e.target.files[0]);
                  }}
                  className="hidden"
                />

                {uploading ? (
                  <div className="flex flex-col items-center">
                    <div className="w-10 h-10 border-3 border-[#F16A21] border-t-transparent rounded-full animate-spin mb-3.5" />
                    <p className="text-sm font-bold text-slate-700">
                      Uploading & Optimizing Media...
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center">
                    <div className="w-14 h-14 rounded-2xl bg-[#FFF4EE] text-[#F16A21] flex items-center justify-center mb-4 group-hover:scale-110 transition-transform shadow-xs">
                      <Upload className="w-7 h-7" />
                    </div>
                    <p className="text-base md:text-lg font-bold text-slate-900">
                      Drop your content here
                    </p>
                    <p className="text-sm text-slate-500 mt-1.5">
                      or <span className="text-[#F16A21] font-bold underline">Browse Files</span> from your device
                    </p>
                    <p className="text-xs text-slate-400 mt-3">
                      Supports JPG, JPEG, PNG, WEBP, MP4, MOV (up to 50MB)
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-5 shadow-xs">
                <div className="flex items-center gap-4 overflow-hidden">
                  <div className="w-20 h-20 rounded-2xl bg-white overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center shadow-xs">
                    {mediaFile.url ? (
                      mediaFile.mimeType.startsWith('video/') ? (
                        <video src={mediaFile.url} className="w-full h-full object-cover" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={mediaFile.url} alt="" className="w-full h-full object-cover" />
                      )
                    ) : (
                      <ImageIcon className="w-8 h-8 text-amber-500" />
                    )}
                  </div>
                  <div className="overflow-hidden">
                    <p className="text-sm md:text-base font-bold text-slate-900 truncate">
                      {mediaFile.name}
                    </p>
                    <p className="text-xs md:text-sm text-slate-500 mt-1">
                      {(mediaFile.size / (1024 * 1024)).toFixed(2)} MB •{' '}
                      {mediaFile.mimeType.split('/')[1]?.toUpperCase()}
                    </p>
                    {mediaFile.url ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600 font-bold mt-1.5">
                        <Check className="w-3.5 h-3.5" /> Ready for multi-broadcast
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-amber-600 font-bold mt-1.5">
                        <AlertCircle className="w-3.5 h-3.5" /> Invalid storage URL (Please re-upload)
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {mediaFile.mimeType.startsWith('video/') && (
                    <button
                      type="button"
                      onClick={() => {
                        const primaryPlat =
                          selectedAccounts.length > 0 && selectedAccounts[0]?.platform
                            ? selectedAccounts[0].platform
                            : 'INSTAGRAM';
                        setAiModalPlatform(primaryPlat);
                        setIsAiVideoModalOpen(true);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F16A21] to-[#FF8C4B] hover:from-[#E05910] hover:to-[#F16A21] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                      title="Generate AI Video Captions"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Generate AI Captions</span>
                    </button>
                  )}
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 text-sm font-semibold border border-slate-200 transition-colors shadow-xs"
                    title="Replace media"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
                    onChange={(e) => {
                      if (e.target.files?.[0]) handleFileUpload(e.target.files[0]);
                    }}
                    className="hidden"
                  />
                  <button
                    onClick={() => setMediaFile(null)}
                    className="p-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-sm font-semibold border border-red-200 transition-colors"
                    title="Remove media"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* STEP 3: MASTER CAPTION & SYNC */}
          <div className="p-6 md:p-8 rounded-3xl bg-white border border-slate-200/90 shadow-xs">
            <div className="flex justify-between mb-4 flex-col md:flex-row gap-2">
              <div>
                <h3 className="text-sm md:text-base font-bold text-slate-900 uppercase tracking-wider flex items-center gap-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-[#F16A21] text-white text-xs font-black shadow-xs">
                    3
                  </span>
                  <span>MASTER CAPTION</span>
                </h3>
                <p className="text-sm text-slate-500 mt-2 ml-10">Write a caption that will be used for all selected platforms.</p>
              </div>

              <div className="flex items-center gap-3 ml-10 md:ml-0">
                <button
                  type="button"
                  onClick={() => {
                    const primaryPlat =
                      activeTab !== 'ALL'
                        ? activeTab
                        : selectedAccountIds.length > 0
                        ? accounts.find((a) => selectedAccountIds.includes(a.id))?.platform || 'INSTAGRAM'
                        : 'INSTAGRAM';
                    setAiModalPlatform(primaryPlat);

                    if (mediaFile && mediaFile.mimeType.startsWith('video/')) {
                      // Video-aware AI caption generation: analyzes actual video
                      setIsAiVideoModalOpen(true);
                    } else {
                      // Text-only post: preserves standard AI caption modal
                      setAiModalTarget('master');
                      setIsAiModalOpen(true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200/90 text-xs font-bold shadow-2xs hover:shadow-xs transition-all cursor-pointer"
                  title={
                    mediaFile && mediaFile.mimeType.startsWith('video/')
                      ? 'Generate video-aware AI caption based on video frames and content'
                      : 'Generate captions and hashtags with AI'
                  }
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#F16A21]" />
                  <span>Generate with AI</span>
                </button>
                <div className="text-sm font-semibold text-slate-400">
                  {masterCaption.length} characters
                </div>
              </div>
            </div>

            <div className="relative">
              <textarea
                rows={5}
                value={masterCaption}
                onChange={(e) => handleMasterCaptionChange(e.target.value)}
                placeholder="Write your post caption here..."
                className="w-full p-4 text-base bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] transition-all resize-y leading-relaxed"
              />
            </div>

            {/* Sync Switch */}
            <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncCaptions}
                  onChange={handleToggleSync}
                  className="rounded-md border-slate-300 bg-white text-[#F16A21] focus:ring-[#F16A21] w-5 h-5 cursor-pointer accent-[#F16A21]"
                />
                <span className="text-sm font-bold text-slate-800">
                  Apply this caption to all selected platforms
                </span>
              </label>

              {!syncCaptions && (
                <span className="text-xs font-bold text-amber-700 bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
                  Custom Platform Overrides Enabled
                </span>
              )}
            </div>
          </div>

          {/* STEP 4: PLATFORM-SPECIFIC TABS & EXPANDABLE FIELDS */}
          <div className="p-6 md:p-8 rounded-3xl bg-white border border-slate-200/90 shadow-xs">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-sm md:text-base font-bold text-slate-900 uppercase tracking-wider flex items-center gap-3">
                <span className="flex items-center justify-center w-7 h-7 rounded-xl bg-[#F16A21] text-white text-xs font-black shadow-xs">
                  4
                </span>
                <span>Platform Customizations</span>
              </h3>
            </div>

            {/* Tabs */}
            <div className="max-w-full flex flex-nowrap xl:flex-wrap items-center gap-2 overflow-x-auto xl:overflow-visible px-1 pb-3 mb-6 border-b border-slate-200">
              <button
                onClick={() => setActiveTab('ALL')}
                className={`px-4 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 transition-all ${
                  activeTab === 'ALL'
                    ? 'bg-[#F16A21] text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                }`}
              >
                All Cards
              </button>
              {SUPPORTED_PLATFORM_IDS.map((plat) => (
                <button
                  key={plat}
                  onClick={() => {
                    setActiveTab(plat);
                    setPreviewPlatform(plat);
                  }}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 transition-all ${
                    activeTab === plat
                      ? 'bg-[#F16A21] text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                  }`}
                >
                  <PlatformIcon platform={plat} size={16} className="w-4 h-4 rounded" />
                  <span>{plat}</span>
                </button>
              ))}
            </div>

            {/* Platform Fields Cards */}
            <div className="space-y-6">
              {/* INSTAGRAM */}
              {(activeTab === 'ALL' || activeTab === 'INSTAGRAM') && (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform="INSTAGRAM" size={22} className="w-5.5 h-5.5 rounded-lg" />
                      <span className="text-base font-bold text-slate-900">Instagram Settings</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {!syncCaptions && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiModalTarget('INSTAGRAM');
                            setAiModalPlatform('INSTAGRAM');
                            setIsAiModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200/90 text-xs font-bold transition-all cursor-pointer"
                          title="Generate custom caption for Instagram with AI"
                        >
                          <Sparkles className="w-3 h-3 text-[#F16A21]" />
                          <span>AI Caption</span>
                        </button>
                      )}
                      <span className="text-xs font-semibold text-slate-500">
                        {platformSettings.INSTAGRAM?.caption?.length || 0} / 2,200 chars
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      Caption
                    </label>
                    <textarea
                      rows={3}
                      disabled={syncCaptions}
                      value={platformSettings.INSTAGRAM?.caption}
                      onChange={(e) => updatePlatformSetting('INSTAGRAM', 'caption', e.target.value)}
                      placeholder="Custom Instagram caption..."
                      className="w-full p-3.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] disabled:opacity-60 leading-relaxed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Content Type
                      </label>
                      <select
                        value={platformSettings.INSTAGRAM?.contentType}
                        onChange={(e) => updatePlatformSetting('INSTAGRAM', 'contentType', e.target.value)}
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      >
                        <option value="POST">Feed Post</option>
                        <option value="REEL">Instagram Reel</option>
                        <option value="CAROUSEL">Carousel</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Hashtags
                      </label>
                      <input
                        type="text"
                        value={platformSettings.INSTAGRAM?.hashtags}
                        onChange={(e) => updatePlatformSetting('INSTAGRAM', 'hashtags', e.target.value)}
                        placeholder="#branding #launch"
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-6 pt-2 text-sm text-slate-700">
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={platformSettings.INSTAGRAM?.allowComments}
                        onChange={(e) => updatePlatformSetting('INSTAGRAM', 'allowComments', e.target.checked)}
                        className="rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21]"
                      />
                      <span>Allow Comments</span>
                    </label>
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={platformSettings.INSTAGRAM?.hideLikes}
                        onChange={(e) => updatePlatformSetting('INSTAGRAM', 'hideLikes', e.target.checked)}
                        className="rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21]"
                      />
                      <span>Hide Like Counts</span>
                    </label>
                  </div>
                </div>
              )}

              {/* FACEBOOK */}
              {(activeTab === 'ALL' || activeTab === 'FACEBOOK') && (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform="FACEBOOK" size={22} className="w-5.5 h-5.5 rounded-lg" />
                      <span className="text-base font-bold text-slate-900">Facebook Settings</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {!syncCaptions && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiModalTarget('FACEBOOK');
                            setAiModalPlatform('FACEBOOK');
                            setIsAiModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200/90 text-xs font-bold transition-all cursor-pointer"
                          title="Generate custom caption for Facebook with AI"
                        >
                          <Sparkles className="w-3 h-3 text-[#F16A21]" />
                          <span>AI Caption</span>
                        </button>
                      )}
                      <span className="text-xs font-semibold text-slate-500">
                        {platformSettings.FACEBOOK?.caption?.length || 0} chars
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      Caption
                    </label>
                    <textarea
                      rows={3}
                      disabled={syncCaptions}
                      value={platformSettings.FACEBOOK?.caption}
                      onChange={(e) => updatePlatformSetting('FACEBOOK', 'caption', e.target.value)}
                      placeholder="Custom Facebook caption..."
                      className="w-full p-3.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] disabled:opacity-60 leading-relaxed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Post Type
                      </label>
                      <select
                        value={platformSettings.FACEBOOK?.contentType}
                        onChange={(e) => updatePlatformSetting('FACEBOOK', 'contentType', e.target.value)}
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      >
                        <option value="POST">Page Post</option>
                        <option value="VIDEO">Page Video</option>
                        <option value="REEL">Facebook Reel</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Optional Link URL
                      </label>
                      <input
                        type="url"
                        value={platformSettings.FACEBOOK?.linkUrl}
                        onChange={(e) => updatePlatformSetting('FACEBOOK', 'linkUrl', e.target.value)}
                        placeholder="https://yourwebsite.com"
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TIKTOK */}
              {(activeTab === 'ALL' || activeTab === 'TIKTOK') && (() => {
                const ttVis = normalizeTikTokPrivacy(tiktokSettings.visibility);
                const isTikTokSelfOnly = ttVis === 'SELF_ONLY';
                const privacyOptions = tiktokCreatorInfo?.privacyLevelOptions || [];
                const onlySelfOnlyPermitted =
                  privacyOptions.length === 1 && privacyOptions[0] === 'SELF_ONLY';
                const disclosureOn = !!tiktokSettings.commercialDisclosureEnabled;
                const brandOrganic = !!tiktokSettings.brandOrganicToggle;
                const brandContent = !!tiktokSettings.brandContentToggle;
                const disclosureIncomplete = disclosureOn && !brandOrganic && !brandContent;
                const commentDisabled =
                  isTikTokSelfOnly || !!tiktokCreatorInfo?.commentDisabled;
                const duetDisabled =
                  isTikTokSelfOnly ||
                  !!tiktokCreatorInfo?.duetDisabled ||
                  (!!mediaFile && !mediaFile.mimeType.startsWith('video/'));
                const stitchDisabled =
                  isTikTokSelfOnly ||
                  !!tiktokCreatorInfo?.stitchDisabled ||
                  (!!mediaFile && !mediaFile.mimeType.startsWith('video/'));
                const maxDurationSec = tiktokCreatorInfo?.maxVideoPostDurationSec;
                const durationExceeded =
                  typeof mediaFile?.duration === 'number' &&
                  typeof maxDurationSec === 'number' &&
                  maxDurationSec > 0 &&
                  mediaFile.duration > maxDurationSec;

                return (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform="TIKTOK" size={22} className="w-5.5 h-5.5 rounded-lg" />
                      <span className="text-base font-bold text-slate-900">TikTok Settings</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {!syncCaptions && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiModalTarget('TIKTOK');
                            setAiModalPlatform('TIKTOK');
                            setIsAiModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200/90 text-xs font-bold transition-all cursor-pointer"
                          title="Generate custom caption for TikTok with AI"
                        >
                          <Sparkles className="w-3 h-3 text-[#F16A21]" />
                          <span>AI Caption</span>
                        </button>
                      )}
                      <span
                        className={`text-xs font-semibold ${
                          tiktokTitleLength > TIKTOK_MAX_TITLE_LENGTH ? 'text-rose-600 font-bold' : 'text-slate-500'
                        }`}
                      >
                        {tiktokTitleLength} / {TIKTOK_MAX_TITLE_LENGTH.toLocaleString()} chars
                      </span>
                    </div>
                  </div>

                  {/* Point 1: Live TikTok Creator Info Header & Availability Guard */}
                  {selectedTikTokAccount && (
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {tiktokCreatorInfo?.creatorAvatarUrl || selectedTikTokAccount.profileImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={tiktokCreatorInfo?.creatorAvatarUrl || selectedTikTokAccount.profileImageUrl}
                            alt={tiktokCreatorInfo?.creatorNickname || selectedTikTokAccount.name}
                            className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-bold shrink-0">
                            {(tiktokCreatorInfo?.creatorNickname || selectedTikTokAccount.name || 'T')[0].toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">
                            {tiktokCreatorInfo?.creatorNickname || selectedTikTokAccount.name}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            @{((tiktokCreatorInfo?.creatorUsername || selectedTikTokAccount.username) || '').replace(/^@/, '')}
                            {typeof maxDurationSec === 'number' && maxDurationSec > 0 && (
                              <span className="ml-2 text-slate-600 font-medium">
                                • Max video length: {maxDurationSec >= 60 ? `${Math.floor(maxDurationSec / 60)}m` : `${maxDurationSec}s`}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => fetchTikTokCreatorInfo(selectedTikTokAccount.id)}
                        disabled={fetchingTikTokCreatorInfo}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors disabled:opacity-50 shrink-0 self-start sm:self-center"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${fetchingTikTokCreatorInfo ? 'animate-spin' : ''}`} />
                        <span>{fetchingTikTokCreatorInfo ? 'Checking...' : 'Refresh Creator Info'}</span>
                      </button>
                    </div>
                  )}

                  {tiktokCreatorInfoError && !tiktokCreatorInfo?.canPost && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{tiktokCreatorInfoError}</span>
                    </div>
                  )}

                  {durationExceeded && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        Attached video duration ({Math.ceil(mediaFile!.duration!)}s) exceeds your TikTok account limit of {maxDurationSec}s. Please upload a shorter video.
                      </span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      Caption & Title
                    </label>
                    <textarea
                      rows={3}
                      disabled={syncCaptions}
                      value={tiktokSettings.caption}
                      onChange={(e) => updatePlatformSetting('TIKTOK', 'caption', e.target.value)}
                      placeholder="Custom TikTok caption..."
                      className="w-full p-3.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] disabled:opacity-60 leading-relaxed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Publishing Method
                      </label>
                      <select
                        value={tiktokSettings.contentType || 'VIDEO'}
                        onChange={(e) => updatePlatformSetting('TIKTOK', 'contentType', e.target.value)}
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] font-semibold"
                      >
                        <option value="VIDEO">Direct Post (video.publish - Production)</option>
                        <option value="INBOX_DRAFT">Creator Inbox (video.upload - Draft)</option>
                      </select>
                      {tiktokSettings.contentType === 'INBOX_DRAFT' && (
                        <p className="text-[11px] text-[#F16A21] mt-1 font-medium">
                          Uploads video to your TikTok app Inbox as a draft for final editing.
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Who can view this video <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={ttVis}
                        disabled={tiktokSettings.contentType === 'INBOX_DRAFT' || fetchingTikTokCreatorInfo}
                        onChange={(e) => updatePlatformSetting('TIKTOK', 'visibility', e.target.value)}
                        className={`w-full p-3 text-sm bg-white border rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] disabled:bg-slate-100 ${
                          tiktokSettings.contentType !== 'INBOX_DRAFT' && !ttVis
                            ? 'border-amber-400'
                            : 'border-slate-200'
                        }`}
                      >
                        <option value="">Select privacy level...</option>
                        {privacyOptions.map((opt) => {
                          const disableSelfOnlyForBranded = opt === 'SELF_ONLY' && brandContent;
                          return (
                            <option
                              key={opt}
                              value={opt}
                              disabled={disableSelfOnlyForBranded}
                              title={disableSelfOnlyForBranded ? 'Branded content visibility cannot be set to private.' : undefined}
                            >
                              {getTikTokPrivacyLabel(opt)}
                              {disableSelfOnlyForBranded ? ' (Unavailable for Branded Content)' : ''}
                            </option>
                          );
                        })}
                      </select>
                      {brandContent && (
                        <p className="text-[11px] text-amber-700 mt-1 font-medium">
                          Branded content visibility cannot be set to private.
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Hashtags
                      </label>
                      <input
                        type="text"
                        value={tiktokSettings.hashtags}
                        onChange={(e) => updatePlatformSetting('TIKTOK', 'hashtags', e.target.value)}
                        placeholder="#fyp #viral"
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      />
                    </div>
                  </div>

                  {/* Point 2: Interaction Settings (Default OFF, Disabled on Creator Settings or SELF_ONLY) */}
                  <div className="pt-1">
                    <div className="text-xs md:text-sm font-bold text-slate-700 mb-2">
                      Allow users to
                    </div>
                    <div className="flex flex-wrap items-center gap-6 text-sm text-slate-700">
                      <label
                        title={
                          isTikTokSelfOnly
                            ? 'Comments are unavailable for Private videos.'
                            : tiktokCreatorInfo?.commentDisabled
                            ? 'Comments are disabled in your TikTok account privacy settings.'
                            : undefined
                        }
                        className={`flex items-center gap-2.5 ${commentDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <input
                          type="checkbox"
                          disabled={commentDisabled}
                          checked={commentDisabled ? false : !!tiktokSettings.allowComments}
                          onChange={(e) => updatePlatformSetting('TIKTOK', 'allowComments', e.target.checked)}
                          className="rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21] disabled:opacity-50"
                        />
                        <span>Comment</span>
                      </label>

                      <label
                        title={
                          isTikTokSelfOnly
                            ? 'Duet is unavailable for Private videos.'
                            : tiktokCreatorInfo?.duetDisabled
                            ? 'Duet is disabled in your TikTok account privacy settings.'
                            : undefined
                        }
                        className={`flex items-center gap-2.5 ${duetDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <input
                          type="checkbox"
                          disabled={duetDisabled}
                          checked={duetDisabled ? false : !!tiktokSettings.allowDuet}
                          onChange={(e) => updatePlatformSetting('TIKTOK', 'allowDuet', e.target.checked)}
                          className="rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21] disabled:opacity-50"
                        />
                        <span>Duet</span>
                      </label>

                      <label
                        title={
                          isTikTokSelfOnly
                            ? 'Stitch is unavailable for Private videos.'
                            : tiktokCreatorInfo?.stitchDisabled
                            ? 'Stitch is disabled in your TikTok account privacy settings.'
                            : undefined
                        }
                        className={`flex items-center gap-2.5 ${stitchDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <input
                          type="checkbox"
                          disabled={stitchDisabled}
                          checked={stitchDisabled ? false : !!tiktokSettings.allowStitch}
                          onChange={(e) => updatePlatformSetting('TIKTOK', 'allowStitch', e.target.checked)}
                          className="rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21] disabled:opacity-50"
                        />
                        <span>Stitch</span>
                      </label>
                    </div>
                    {(isTikTokSelfOnly ||
                      tiktokCreatorInfo?.commentDisabled ||
                      tiktokCreatorInfo?.duetDisabled ||
                      tiktokCreatorInfo?.stitchDisabled) && (
                      <p className="text-xs text-slate-500 font-medium mt-2">
                        {isTikTokSelfOnly
                          ? 'Interactions (Comment, Duet, Stitch) are automatically disabled for Private (Only You) videos.'
                          : 'Grayed-out interactions are disabled in your TikTok creator privacy settings.'}
                      </p>
                    )}
                  </div>

                  {/* Point 3: Commercial Content Disclosure */}
                  {tiktokSettings.contentType !== 'INBOX_DRAFT' && (
                    <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="text-sm font-bold text-slate-900">
                            Disclose commercial content
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                            Turn on to disclose that this video promotes goods or services in exchange for something of value. Your video could promote yourself, a third party, or both.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={disclosureOn}
                          onClick={() =>
                            updatePlatformSetting(
                              'TIKTOK',
                              'commercialDisclosureEnabled',
                              !disclosureOn
                            )
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            disclosureOn ? 'bg-[#F16A21]' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                              disclosureOn ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      {disclosureOn && (
                        <div className="pt-2 border-t border-slate-100 space-y-3">
                          <label className="flex items-start gap-3 cursor-pointer p-2.5 rounded-xl hover:bg-slate-50 border border-transparent hover:border-slate-200 transition-colors">
                            <input
                              type="checkbox"
                              checked={brandOrganic}
                              onChange={(e) =>
                                updatePlatformSetting('TIKTOK', 'brandOrganicToggle', e.target.checked)
                              }
                              className="mt-0.5 rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21]"
                            />
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-bold text-slate-900">Your brand</span>
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                  Promotional content
                                </span>
                              </div>
                              <p className="text-xs text-slate-500">
                                You are promoting yourself or your own business. This content will be classified as Brand Organic.
                              </p>
                            </div>
                          </label>

                          <label
                            title={
                              onlySelfOnlyPermitted
                                ? 'Branded content visibility cannot be set to private.'
                                : undefined
                            }
                            className={`flex items-start gap-3 p-2.5 rounded-xl border transition-colors ${
                              onlySelfOnlyPermitted
                                ? 'opacity-50 cursor-not-allowed bg-slate-50 border-slate-200'
                                : 'cursor-pointer hover:bg-slate-50 border-transparent hover:border-slate-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={onlySelfOnlyPermitted}
                              checked={onlySelfOnlyPermitted ? false : brandContent}
                              onChange={(e) =>
                                updatePlatformSetting('TIKTOK', 'brandContentToggle', e.target.checked)
                              }
                              className="mt-0.5 rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21]"
                            />
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-bold text-slate-900">Branded content</span>
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-[#F16A21] border border-orange-200">
                                  Paid partnership
                                </span>
                              </div>
                              <p className="text-xs text-slate-500">
                                You are promoting another brand or a third party. This content will be classified as Branded Content.
                                {onlySelfOnlyPermitted && ' (Disabled: Branded content cannot be set to private.)'}
                              </p>
                            </div>
                          </label>

                          {disclosureIncomplete ? (
                            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                              <span>
                                You need to indicate if your content promotes yourself, a third party, or both.
                              </span>
                            </div>
                          ) : (
                            <div className="p-2.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium">
                              Your video will be labeled as{' '}
                              <span className="font-bold text-slate-900">
                                &ldquo;{brandContent ? 'Paid partnership' : 'Promotional content'}&rdquo;
                              </span>
                              .
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Point 4 & 5: Conditional Compliance Declaration, Explicit Consent & Processing Notice */}
                  {tiktokSettings.contentType !== 'INBOX_DRAFT' && (
                    <div className="p-4 rounded-xl bg-orange-50/70 border border-orange-200 space-y-2.5">
                      <p className="text-xs text-slate-700 leading-relaxed font-medium">
                        {renderTikTokPolicyDeclaration()}
                      </p>

                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!tiktokSettings.tiktokConsentAccepted}
                          onChange={(e) =>
                            updatePlatformSetting('TIKTOK', 'tiktokConsentAccepted', e.target.checked)
                          }
                          className="mt-0.5 rounded border-slate-300 bg-white text-[#F16A21] w-4 h-4 accent-[#F16A21]"
                        />
                        <span className="text-xs font-bold text-slate-900 leading-relaxed">
                          I confirm these TikTok post settings and consent to PostNexa publishing this video directly to my TikTok account.
                        </span>
                      </label>

                      <p className="text-[11px] text-orange-900 font-medium leading-relaxed">
                        Note: After publishing, uploaded videos may take a few minutes to process before appearing on your TikTok profile.
                      </p>
                    </div>
                  )}
                </div>
                );
              })()}

              {/* YOUTUBE */}
              {(activeTab === 'ALL' || activeTab === 'YOUTUBE') && (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform="YOUTUBE" size={22} className="w-5.5 h-5.5 rounded-lg" />
                      <span className="text-base font-bold text-slate-900">YouTube Settings</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAiModalTarget('YOUTUBE');
                          setAiModalPlatform('YOUTUBE');
                          setIsAiModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200/90 text-xs font-bold transition-all cursor-pointer"
                        title="Generate video title and description with AI"
                      >
                        <Sparkles className="w-3 h-3 text-[#F16A21]" />
                        <span>AI Generator</span>
                      </button>
                      <span className="text-xs text-amber-800 font-bold bg-amber-50 px-2.5 py-1 rounded-md border border-amber-200">
                        Independent Video Title
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      Video Title (Required for YouTube)
                    </label>
                    <input
                      type="text"
                      value={platformSettings.YOUTUBE?.youtubeTitle}
                      onChange={(e) => updatePlatformSetting('YOUTUBE', 'youtubeTitle', e.target.value)}
                      placeholder="Enter YouTube Video Title..."
                      className="w-full p-3.5 text-base bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      YouTube Description
                    </label>
                    <textarea
                      rows={3}
                      value={platformSettings.YOUTUBE?.caption}
                      onChange={(e) => updatePlatformSetting('YOUTUBE', 'caption', e.target.value)}
                      placeholder="YouTube description..."
                      className="w-full p-3.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] disabled:opacity-60 leading-relaxed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Visibility
                      </label>
                      <select
                        value={platformSettings.YOUTUBE?.visibility}
                        onChange={(e) => updatePlatformSetting('YOUTUBE', 'visibility', e.target.value)}
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      >
                        <option value="PUBLIC">Public</option>
                        <option value="UNLISTED">Unlisted</option>
                        <option value="PRIVATE">Private</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Tags
                      </label>
                      <input
                        type="text"
                        value={platformSettings.YOUTUBE?.hashtags}
                        onChange={(e) => updatePlatformSetting('YOUTUBE', 'hashtags', e.target.value)}
                        placeholder="tech, saas, growth"
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* LINKEDIN */}
              {(activeTab === 'ALL' || activeTab === 'LINKEDIN') && (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform="LINKEDIN" size={22} className="w-5.5 h-5.5 rounded-lg" />
                      <span className="text-base font-bold text-slate-900">LinkedIn Settings</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {!syncCaptions && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiModalTarget('LINKEDIN');
                            setAiModalPlatform('LINKEDIN');
                            setIsAiModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200/90 text-xs font-bold transition-all cursor-pointer"
                          title="Generate custom post text for LinkedIn with AI"
                        >
                          <Sparkles className="w-3 h-3 text-[#F16A21]" />
                          <span>AI Post</span>
                        </button>
                      )}
                      <span className="text-xs font-semibold text-slate-500">
                        {platformSettings.LINKEDIN?.caption?.length || 0} / 3,000 chars
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      Post Text
                    </label>
                    <textarea
                      rows={3}
                      disabled={syncCaptions}
                      value={platformSettings.LINKEDIN?.caption}
                      onChange={(e) => updatePlatformSetting('LINKEDIN', 'caption', e.target.value)}
                      placeholder="Custom LinkedIn post text..."
                      className="w-full p-3.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] disabled:opacity-60 leading-relaxed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Audience Target
                      </label>
                      <select
                        value={platformSettings.LINKEDIN?.visibility}
                        onChange={(e) => updatePlatformSetting('LINKEDIN', 'visibility', e.target.value)}
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      >
                        <option value="PUBLIC">Anyone (Public)</option>
                        <option value="CONNECTIONS_ONLY">Connections Only</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Hashtags
                      </label>
                      <input
                        type="text"
                        value={platformSettings.LINKEDIN?.hashtags}
                        onChange={(e) => updatePlatformSetting('LINKEDIN', 'hashtags', e.target.value)}
                        placeholder="#business #growth"
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* X / TWITTER */}
              {(activeTab === 'ALL' || activeTab === 'X') && (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform="X" size={22} className="w-5.5 h-5.5 rounded-lg" />
                      <span className="text-base font-bold text-slate-900">X / Twitter Settings</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {!syncCaptions && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiModalTarget('X');
                            setAiModalPlatform('X');
                            setIsAiModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200/90 text-xs font-bold transition-all cursor-pointer"
                          title="Generate custom tweet text for X with AI (under 280 chars)"
                        >
                          <Sparkles className="w-3 h-3 text-[#F16A21]" />
                          <span>AI Tweet</span>
                        </button>
                      )}
                      <span
                        className={`text-xs font-black ${
                          (platformSettings.X?.caption?.length || 0) > 280
                            ? 'text-red-500'
                            : 'text-slate-500'
                        }`}
                      >
                        {platformSettings.X?.caption?.length || 0} / 280 chars
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      Tweet Text
                    </label>
                    <textarea
                      rows={3}
                      disabled={syncCaptions}
                      value={platformSettings.X?.caption}
                      onChange={(e) => updatePlatformSetting('X', 'caption', e.target.value)}
                      placeholder="What is happening?!"
                      className={`w-full p-3.5 text-sm bg-white border rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 disabled:opacity-60 leading-relaxed ${
                        (platformSettings.X?.caption?.length || 0) > 280
                          ? 'border-red-500 focus:ring-red-500/20'
                          : 'border-slate-200 focus:ring-[#F16A21]/20 focus:border-[#F16A21]'
                      }`}
                    />
                  </div>

                  {(platformSettings.X?.caption?.length || 0) > 280 && (
                    <p className="text-xs font-bold text-red-500 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4" /> Character limit exceeded by{' '}
                      {(platformSettings.X?.caption?.length || 0) - 280} characters.
                    </p>
                  )}
                </div>
              )}

              {/* PINTEREST */}
              {(activeTab === 'ALL' || activeTab === 'PINTEREST') && (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform="PINTEREST" size={22} className="w-5.5 h-5.5 rounded-lg" />
                      <span className="text-base font-bold text-slate-900">Pinterest Settings</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {!syncCaptions && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiModalTarget('PINTEREST');
                            setAiModalPlatform('PINTEREST');
                            setIsAiModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F16A21] border border-orange-200/90 text-xs font-bold transition-all cursor-pointer"
                          title="Generate custom description for Pinterest with AI"
                        >
                          <Sparkles className="w-3 h-3 text-[#F16A21]" />
                          <span>AI Description</span>
                        </button>
                      )}
                      <span className="text-xs font-semibold text-slate-500">
                        {platformSettings.PINTEREST?.caption?.length || 0} / 500 chars
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      Caption / Description
                    </label>
                    <textarea
                      rows={3}
                      disabled={syncCaptions}
                      value={platformSettings.PINTEREST?.caption}
                      onChange={(e) => updatePlatformSetting('PINTEREST', 'caption', e.target.value)}
                      placeholder="Custom Pinterest description..."
                      className="w-full p-3.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] disabled:opacity-60 leading-relaxed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Board
                      </label>
                      <select
                          value={platformSettings.PINTEREST?.boardName || ''}
                          onChange={(e) => updatePlatformSetting('PINTEREST', 'boardName', e.target.value)}
                          className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                        >
                          <option value="">-- Select a Board --</option>
                          {pinterestBoards.map(b => (
                             <option key={b.id} value={b.id}>{b.name} ({b.accountName})</option>
                          ))}
                        </select>
                        {fetchingBoards && <p className="text-xs text-[#F16A21] mt-1">Loading boards...</p>}
                    </div>

                    <div>
                      <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                        Optional Link
                      </label>
                      <input
                        type="url"
                        value={platformSettings.PINTEREST?.linkUrl}
                        onChange={(e) => updatePlatformSetting('PINTEREST', 'linkUrl', e.target.value)}
                        placeholder="https://yourwebsite.com"
                        className="w-full p-3 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                      />
                    </div>
                  </div>

                  {renderPlatformMediaPreview()}
                </div>
              )}

              {/* SNAPCHAT */}
              {(activeTab === 'ALL' || activeTab === 'SNAPCHAT') && (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform="SNAPCHAT" size={22} className="w-5.5 h-5.5 rounded-lg" />
                      <span className="text-base font-bold text-slate-900">Snapchat Settings</span>
                    </div>
                    <span className="text-xs font-semibold text-slate-500">
                      {platformSettings.SNAPCHAT?.caption?.length || 0} / 250 chars
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-1.5">
                      Caption
                    </label>
                    <textarea
                      rows={3}
                      disabled={syncCaptions}
                      value={platformSettings.SNAPCHAT?.caption}
                      onChange={(e) => updatePlatformSetting('SNAPCHAT', 'caption', e.target.value)}
                      placeholder="Custom Snapchat caption..."
                      className="w-full p-3.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] disabled:opacity-60 leading-relaxed"
                    />
                  </div>

                  {renderPlatformMediaPreview()}
                </div>
              )}
            </div>
          </div>

          <div className="pb-32" />

          {/* PUBLISHING ACTIONS BAR */}
          <div className="sticky bottom-4 md:bottom-6 z-20 p-4 md:p-6 rounded-3xl bg-white/95 backdrop-blur-xl border border-slate-200 shadow-xl flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={publishing}
                className="flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors disabled:opacity-50 w-full sm:w-auto"
              >
                <Save className="w-4 h-4 text-slate-500" />
                <span>Save Draft</span>
              </button>
            </div>

            <div className="flex flex-col items-stretch sm:items-end gap-2 w-full sm:w-auto">
              {tiktokDirectPostBlockReason && (
                <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 flex items-center gap-1.5 max-w-md">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{tiktokDirectPostBlockReason}</span>
                </div>
              )}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-3.5 w-full sm:w-auto">
                <button
                  type="button"
                  title={tiktokDirectPostBlockReason || undefined}
                  onClick={() => {
                    setScheduleStep('FORM');
                    setShowScheduleModal(true);
                  }}
                  disabled={publishing || selectedAccounts.length === 0 || !!tiktokDirectPostBlockReason}
                  className="flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold rounded-2xl bg-[#FFF4EE] hover:bg-orange-100 text-[#F16A21] border border-orange-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed w-full sm:w-auto"
                >
                  <Clock className="w-4 h-4 text-[#F16A21]" />
                  <span>Schedule Post</span>
                </button>

                <button
                  type="button"
                  title={tiktokDirectPostBlockReason || undefined}
                  onClick={() => setShowPublishConfirmModal(true)}
                  disabled={publishing || selectedAccounts.length === 0 || !!tiktokDirectPostBlockReason}
                  className="flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-black rounded-2xl bg-[#F16A21] hover:bg-[#D95610] text-white shadow-lg shadow-orange-500/25 transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {publishing ? (
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>Post Now ({selectedAccounts.length})</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Live Preview Panel */}
        <div className="space-y-6">
          <div className="sticky top-28 p-6 md:p-8 rounded-3xl bg-white border border-slate-200/90 shadow-xs">
            <div className="flex items-center justify-between mb-5 flex-wrap gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <Eye className="w-5 h-5 text-[#F16A21]" />
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Live Platform Preview
                  </h3>
                </div>
                <p className="text-sm text-slate-500 mt-2">See how your post will look on each platform.</p>
              </div>

              {/* Platform Switcher Buttons */}
              <div className="flex items-center gap-1.5">
                {SUPPORTED_PLATFORM_IDS.filter(plat => 
                  selectedAccounts.length > 0 
                    ? selectedAccounts.some(a => a.platform === plat) 
                    : accounts.length > 0 
                      ? accounts.some(a => a.platform === plat) 
                      : true
                ).map((plat) => (
                  <button
                    key={plat}
                    onClick={() => setPreviewPlatform(plat)}
                    title={`Preview on ${plat}`}
                    className={`p-2 rounded-xl transition-all ${
                      previewPlatform === plat
                        ? 'bg-[#F16A21] text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <PlatformIcon platform={plat} size={16} className="w-4 h-4 rounded" />
                  </button>
                ))}
              </div>
            </div>

            {/* PREVIEW CONTAINER */}
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 min-h-[460px] flex flex-col justify-between shadow-inner">
              <div>
                {/* Simulated Platform Header */}
                {(() => {
                  const previewAcc =
                    selectedAccounts.find((a) => a.platform === previewPlatform) ||
                    accounts.find((a) => a.platform === previewPlatform);
                  const previewAvatarUrl =
                    previewPlatform === 'TIKTOK'
                      ? tiktokCreatorInfo?.creatorAvatarUrl || previewAcc?.profileImageUrl
                      : previewAcc?.profileImageUrl;
                  const previewDisplayName =
                    (previewPlatform === 'TIKTOK'
                      ? tiktokCreatorInfo?.creatorNickname || previewAcc?.name
                      : previewAcc?.name) || 'Your Channel';
                  const previewRawHandle =
                    (previewPlatform === 'TIKTOK'
                      ? tiktokCreatorInfo?.creatorUsername || previewAcc?.username
                      : previewAcc?.username) || '';
                  const previewHandle = previewRawHandle
                    ? previewRawHandle.startsWith('@')
                      ? previewRawHandle
                      : `@${previewRawHandle}`
                    : '@yourchannel';

                  return (
                    <div className="flex items-center justify-between pb-3.5 border-b border-slate-200 mb-4">
                      <div className="flex items-center gap-3">
                        {previewAvatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={previewAvatarUrl}
                            alt={previewDisplayName}
                            className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#F16A21] to-amber-500 flex items-center justify-center text-white text-sm font-bold shrink-0">
                            {previewDisplayName[0].toUpperCase()}
                          </div>
                        )}
                        <div>
                          <p className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <span>{previewDisplayName}</span>
                            <PlatformIcon platform={previewPlatform} size={14} className="w-3.5 h-3.5 rounded" />
                          </p>
                          <p className="text-xs text-slate-500">
                            {previewHandle} • Just now
                          </p>
                        </div>
                      </div>

                      <span className="text-slate-400 font-bold text-sm">•••</span>
                    </div>
                  );
                })()}

                {/* YouTube Video Title if applicable */}
                {previewPlatform === 'YOUTUBE' && (
                  <div className="mb-3">
                    <h4 className="text-sm md:text-base font-bold text-slate-900 line-clamp-2">
                      {platformSettings.YOUTUBE?.youtubeTitle || 'Untitled YouTube Video'}
                    </h4>
                  </div>
                )}

                {/* TikTok Commercial Disclosure & Creator Info in Preview */}
                {previewPlatform === 'TIKTOK' && (
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    {tiktokCommercialBadge && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-900 text-white">
                        {tiktokCommercialBadge}
                      </span>
                    )}
                    {normalizeTikTokPrivacy(tiktokSettings.visibility) && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-slate-200 text-slate-600">
                        {getTikTokPrivacyLabel(normalizeTikTokPrivacy(tiktokSettings.visibility))}
                      </span>
                    )}
                  </div>
                )}

                {/* Caption / Description Preview */}
                <div className={`text-sm md:text-base mb-4 whitespace-pre-wrap leading-relaxed ${hasCaption ? 'text-slate-800' : 'text-slate-400 italic'}`}>
                  {currentPreviewText}
                  {currentPreviewHashtags && (
                    <span className="text-[#F16A21] font-bold ml-2 not-italic">
                      {currentPreviewHashtags}
                    </span>
                  )}
                </div>

                {/* Media Preview Box */}
                <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 aspect-video flex items-center justify-center relative shadow-xs">
                  {mediaFile ? (
                    !mediaFile.url ? (
                      <div className="text-center p-6">
                        <AlertCircle className="w-10 h-10 text-amber-500 mx-auto mb-2" />
                        <p className="text-xs font-semibold text-amber-700">Media file unavailable</p>
                        <p className="text-[11px] text-slate-500 mt-1">Invalid storage URL. Please re-upload video.</p>
                      </div>
                    ) : mediaFile.mimeType.startsWith('video/') ? (
                      <video
                        src={mediaFile.url}
                        controls
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaFile.url}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    )
                  ) : (
                    <div className="text-center p-6">
                      <ImageIcon className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                      <p className="text-xs font-semibold text-slate-500">No media attached</p>
                    </div>
                  )}
                </div>
              </div>

            </div>

            <div className="mt-4 text-center text-xs text-slate-500 font-medium">
              Interactive preview rendering simulation for {previewPlatform}
            </div>
          </div>
        </div>
      </div>

      {/* CONFIRM RE-SYNC MODAL */}
      {showSyncWarningModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto bg-white border border-slate-200 rounded-3xl p-8 shadow-2xl">
            <h4 className="text-base font-bold text-slate-900 mb-2">
              Replace platform-specific captions with the Master Caption?
            </h4>
            <p className="text-sm text-slate-600 mb-8 leading-relaxed">
              Enabling synchronization will overwrite custom edits on all platform cards with your current Master Caption.
            </p>
            <div className="flex items-center justify-end gap-3.5">
              <button
                onClick={() => setShowSyncWarningModal(false)}
                className="px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmReSync}
                className="px-5 py-2.5 text-sm font-bold text-white bg-[#F16A21] hover:bg-[#D95610] rounded-xl transition-colors shadow-xs"
              >
                Replace & Sync
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POST NOW CONFIRMATION MODAL */}
      {showPublishConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto bg-white border border-slate-200 rounded-3xl p-8 shadow-2xl">
            <h4 className="text-base font-bold text-slate-900 mb-2">
              Publish this content to {selectedAccounts.length} account(s)?
            </h4>
            <p className="text-sm text-slate-600 mb-5">
              Your post will immediately be broadcast across:
            </p>

            <div className="space-y-2.5 mb-6">
              {selectedAccounts.map((acc) => (
                <div
                  key={acc.id}
                  data-publish-confirm-account="true"
                  data-account-platform={acc.platform}
                  className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                >
                  <PlatformIcon platform={acc.platform} size={20} className="w-5 h-5 rounded" />
                  <span className="font-bold text-slate-900">{acc.name}</span>
                  <span className="text-xs text-slate-500">(@{acc.username})</span>
                </div>
              ))}
            </div>

            {renderTikTokModalSummary()}

            <div className="flex items-center justify-end gap-3.5">
              <button
                onClick={() => setShowPublishConfirmModal(false)}
                className="px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handlePublishNow}
                className="flex items-center gap-2 px-6 py-2.5 text-sm font-black text-white bg-[#F16A21] hover:bg-[#D95610] rounded-xl shadow-lg shadow-orange-500/25 transition-all"
              >
                <Send className="w-4 h-4" />
                <span>Publish Now</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SCHEDULING MODAL */}
      {showScheduleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto bg-white border border-slate-200 rounded-3xl p-8 shadow-2xl">
            {scheduleStep === 'FORM' ? (
              <>
                <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-200">
                  <Clock className="w-6 h-6 text-[#F16A21]" />
                  <h4 className="text-base font-bold text-slate-900">Schedule Content Broadcast</h4>
                </div>

                {scheduleError && (
                  <div className="mb-5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{scheduleError}</span>
                  </div>
                )}

                <div className="space-y-5 mb-8">
                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-2">
                      Publish Date
                    </label>
                    <input
                      ref={scheduleDateInputRef}
                      type="date"
                      required
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-2">
                      Publish Time
                    </label>
                    <input
                      ref={scheduleTimeInputRef}
                      type="time"
                      required
                      value={scheduledTime}
                      onChange={(e) => setScheduledTime(e.target.value)}
                      className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs md:text-sm font-bold text-slate-700 mb-2">
                      Timezone
                    </label>
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21]"
                    >
                      {TIMEZONE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3.5">
                  <button
                    onClick={closeScheduleModal}
                    className="px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleReviewSchedule}
                    className="flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-[#F16A21] hover:bg-[#D95610] rounded-xl transition-all shadow-lg shadow-orange-500/25"
                  >
                    <Clock className="w-4 h-4" />
                    <span>Review Schedule</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200">
                  <button
                    type="button"
                    onClick={() => setScheduleStep('FORM')}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <h4 className="text-base font-bold text-slate-900">Schedule Post</h4>
                </div>

                {scheduleError && (
                  <div className="mb-5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{scheduleError}</span>
                  </div>
                )}

                <div className="space-y-5 mb-8">
                  <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Scheduled for
                    </span>
                    <p className="text-lg font-black text-slate-900 mt-1.5">
                      {scheduleDateLabel} at {scheduleTimeLabel}
                    </p>
                  </div>

                  <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Timezone
                    </span>
                    <p className="text-base font-bold text-[#F16A21] mt-1.5">
                      {scheduleTimezoneLabel}
                    </p>
                  </div>

                  <div>
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Platforms
                    </span>
                    <div className="space-y-2.5 mt-2.5">
                      {selectedAccounts.map((acc) => (
                        <div
                          key={acc.id}
                          data-schedule-review-account="true"
                          data-account-platform={acc.platform}
                          className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                        >
                          <PlatformIcon platform={acc.platform} size={20} className="w-5 h-5 rounded" />
                          <span className="font-bold text-slate-900">{acc.platform}</span>
                          <span className="text-xs text-slate-500">(@{acc.username})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {renderTikTokModalSummary()}

                <div className="flex items-center justify-end gap-3.5">
                  <button
                    onClick={closeScheduleModal}
                    disabled={publishing}
                    className="px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSchedulePost}
                    disabled={publishing}
                    className="flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-[#F16A21] hover:bg-[#D95610] rounded-xl transition-all shadow-lg shadow-orange-500/25 disabled:opacity-50"
                  >
                    {publishing ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Clock className="w-4 h-4" />
                    )}
                    <span>Confirm Schedule</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal: Confirm Clear / Discard Form */}
      {showClearConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 md:p-8 shadow-2xl">
            <div className="flex items-center gap-3 text-amber-600 mb-4">
              <AlertCircle className="w-6 h-6" />
              <h4 className="text-lg font-bold text-slate-900">Discard In-Progress Post?</h4>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              You have unsaved content in the composer. Starting a fresh post will clear your caption, media, and platform customizations.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowClearConfirmModal(false)}
                className="px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 rounded-xl"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={confirmResetForm}
                className="px-5 py-2 text-sm font-bold text-white bg-[#F16A21] hover:bg-[#D95610] rounded-xl shadow-xs transition-all"
              >
                Clear Form
              </button>
            </div>
          </div>
        </div>
      )}
      {/* AI CAPTION & HASHTAG STUDIO MODAL */}
      <AiCaptionModal
        isOpen={isAiModalOpen}
        onClose={() => setIsAiModalOpen(false)}
        initialPlatform={aiModalPlatform}
        initialTopic={masterCaption ? masterCaption.slice(0, 100) : ''}
        existingText={
          aiModalTarget === 'master'
            ? masterCaption
            : platformSettings[aiModalTarget]?.caption || ''
        }
        onInsert={handleAiInsert}
      />
      {/* AI VIDEO CAPTION GENERATOR MODAL */}
      <AiVideoCaptionModal
        isOpen={isAiVideoModalOpen}
        onClose={() => setIsAiVideoModalOpen(false)}
        initialPlatform={activeTab !== 'ALL' ? activeTab : (selectedAccounts[0]?.platform || 'INSTAGRAM')}
        initialVideos={
          mediaFile && mediaFile.mimeType.startsWith('video/')
            ? [
                {
                  id: mediaFile.id,
                  videoUrl: mediaFile.url,
                  name: mediaFile.name,
                  size: mediaFile.size,
                  mimeType: mediaFile.mimeType,
                  thumbnailUrl: mediaFile.thumbnailUrl,
                  file: mediaFile.file,
                },
              ]
            : []
        }
        onApplyToItem={({ content: aiResult }) => {
          if (aiResult.title) {
            setPlatformSettings((prev) => ({
              ...prev,
              YOUTUBE: {
                ...prev.YOUTUBE,
                youtubeTitle: aiResult.title,
                youtubeTitleManualOverride: true,
              },
            }));
          }
          const fullCaption = `${aiResult.caption}\n\n${aiResult.hashtags.join(' ')}`.trim();
          handleMasterCaptionChange(fullCaption);
          if (aiResult.platform && platformSettings[aiResult.platform]) {
            setPlatformSettings((prev) => ({
              ...prev,
              [aiResult.platform]: {
                ...prev[aiResult.platform],
                caption: aiResult.caption,
                hashtags: aiResult.hashtags.join(' '),
                youtubeTitle: aiResult.title || prev[aiResult.platform]?.youtubeTitle,
              },
            }));
          }
        }}
      />
    </div>
    </AppLayout>
  );
}







