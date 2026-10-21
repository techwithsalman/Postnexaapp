'use client';

import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Wand2,
  RefreshCw,
  Copy,
  Check,
  AlertCircle,
  X,
  Languages,
  Hash,
  ArrowRight,
  Plus,
  CornerDownLeft,
  ChevronDown,
  Info,
} from 'lucide-react';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import {
  AiPlatform,
  AiTone,
  AiLanguage,
  PLATFORM_LIMITS,
  CaptionVariation,
} from '@/lib/ai/types';

export interface AiInsertPayload {
  caption: string;
  headline?: string;
  hashtags: string[];
  hashtagsString: string;
  combinedText: string;
}

interface AiCaptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlatform?: string;
  initialTopic?: string;
  existingText?: string;
  onInsert: (payload: AiInsertPayload, mode: 'replace' | 'append') => void;
}

const PLATFORMS: { id: AiPlatform; label: string }[] = [
  { id: 'INSTAGRAM', label: 'Instagram' },
  { id: 'TIKTOK', label: 'TikTok' },
  { id: 'FACEBOOK', label: 'Facebook' },
  { id: 'X', label: 'X (Twitter)' },
  { id: 'LINKEDIN', label: 'LinkedIn' },
  { id: 'YOUTUBE', label: 'YouTube' },
  { id: 'PINTEREST', label: 'Pinterest' },
];

const TONES: { id: AiTone; label: string; icon: string }[] = [
  { id: 'VIRAL', label: 'Viral & Hooky', icon: '🚀' },
  { id: 'FRIENDLY', label: 'Friendly & Warm', icon: '😊' },
  { id: 'PROFESSIONAL', label: 'Professional', icon: '💼' },
  { id: 'CASUAL', label: 'Casual & Relaxed', icon: '☕' },
  { id: 'EDUCATIONAL', label: 'Educational & Value', icon: '💡' },
  { id: 'FUNNY', label: 'Humorous & Fun', icon: '😄' },
  { id: 'SALES', label: 'Sales & Promotional', icon: '🎯' },
];

const LANGUAGES: { id: AiLanguage; label: string; native: string }[] = [
  { id: 'ENGLISH', label: 'English', native: 'English' },
  { id: 'URDU', label: 'Urdu', native: 'اردو' },
  { id: 'SPANISH', label: 'Spanish', native: 'Español' },
  { id: 'ARABIC', label: 'Arabic', native: 'العربية' },
  { id: 'FRENCH', label: 'French', native: 'Français' },
  { id: 'GERMAN', label: 'German', native: 'Deutsch' },
];

export function AiCaptionModal({
  isOpen,
  onClose,
  initialPlatform = 'INSTAGRAM',
  initialTopic = '',
  existingText = '',
  onInsert,
}: AiCaptionModalProps) {
  // Input states
  const [topic, setTopic] = useState(initialTopic);
  const [description, setDescription] = useState('');
  const [platform, setPlatform] = useState<AiPlatform>('INSTAGRAM');
  const [tone, setTone] = useState<AiTone>('VIRAL');
  const [language, setLanguage] = useState<AiLanguage>('ENGLISH');
  const [includeEmojis, setIncludeEmojis] = useState(true);
  const [includeCallToAction, setIncludeCallToAction] = useState(true);
  const [hashtagCount, setHashtagCount] = useState<number>(5);

  // Status & balance states
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [creditsRemaining, setCreditsRemaining] = useState<number | null>(null);
  const [dailyQuota, setDailyQuota] = useState<{ limit: number; remaining: number; used: number } | null>(null);
  const [providerInfo, setProviderInfo] = useState<{ configured: boolean; provider: string } | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [adminOnly, setAdminOnly] = useState<boolean>(false);

  // Results state
  const [variations, setVariations] = useState<CaptionVariation[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [insertChoiceId, setInsertChoiceId] = useState<string | null>(null);
  const [regeneratingIndex, setRegeneratingIndex] = useState<number | null>(null);

  // Sync initial platform when opened
  useEffect(() => {
    if (isOpen) {
      if (initialPlatform) {
        const matched = PLATFORMS.find(
          (p) => p.id.toUpperCase() === initialPlatform.toUpperCase()
        );
        if (matched) {
          setPlatform(matched.id);
          setHashtagCount(PLATFORM_LIMITS[matched.id]?.recommendedHashtags || 5);
        }
      }
      if (initialTopic && !topic) {
        setTopic(initialTopic);
      }
      fetchBalanceAndStatus();
    }
  }, [isOpen, initialPlatform]);

  // Update recommended hashtags when platform changes
  const handlePlatformChange = (newPlatform: AiPlatform) => {
    setPlatform(newPlatform);
    setHashtagCount(PLATFORM_LIMITS[newPlatform]?.recommendedHashtags || 5);
  };

  const fetchBalanceAndStatus = async () => {
    try {
      const res = await fetch('/api/ai/generate-caption');
      if (res.ok) {
        const data = await res.json();
        setCreditsRemaining(data.creditsRemaining);
        setProviderInfo({
          configured: data.providerConfigured,
          provider: data.provider,
        });
        if (typeof data.adminOnly === 'boolean') setAdminOnly(data.adminOnly);
        if (typeof data.isAdmin === 'boolean') setIsAdmin(data.isAdmin);
        if (typeof data.dailyRemaining === 'number') {
          setDailyQuota({
            limit: data.dailyLimit || 20,
            remaining: data.dailyRemaining,
            used: data.dailyUsed || 0,
          });
        }
      }
    } catch (err) {
      console.warn('[AI Modal] Failed to fetch credits balance:', err);
    }
  };

  const handleGenerate = async () => {
    if (!topic.trim()) {
      setErrorMessage('Please enter a topic or concept for your post.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setErrorCode(null);
    setInsertChoiceId(null);

    const idempotencyKey = `gen_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    try {
      const res = await fetch('/api/ai/generate-caption', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          topic: topic.trim(),
          description: description.trim() || undefined,
          platform,
          tone,
          language,
          includeEmojis,
          includeCallToAction,
          hashtagCount,
          idempotencyKey,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMessage(data?.error || `Generation failed (HTTP ${res.status})`);
        setErrorCode(data?.code || 'GENERATION_ERROR');
        return;
      }

      if (data.variations && Array.isArray(data.variations)) {
        setVariations(data.variations);
        if (typeof data.creditsRemaining === 'number') {
          setCreditsRemaining(data.creditsRemaining);
        }
        if (typeof data.dailyRemaining === 'number') {
          setDailyQuota({
            limit: data.dailyLimit || 20,
            remaining: data.dailyRemaining,
            used: (data.dailyLimit || 20) - data.dailyRemaining,
          });
        }
      } else {
        setErrorMessage('Received unexpected format from AI service.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Network error occurred while connecting to AI service.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegenerateVariation = async (variation: CaptionVariation, index: number) => {
    if (!topic.trim()) {
      setErrorMessage('Please enter a topic or concept for your post.');
      return;
    }

    setRegeneratingIndex(index);
    setErrorMessage(null);
    setErrorCode(null);

    const lengthTiers: ('SHORT' | 'MEDIUM' | 'LONG')[] = ['SHORT', 'MEDIUM', 'LONG'];
    const targetLength = variation.lengthType || lengthTiers[index] || 'MEDIUM';
    const idempotencyKey = `regen_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    try {
      const res = await fetch('/api/ai/generate-caption', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          topic: topic.trim(),
          description: description.trim() || undefined,
          platform,
          tone,
          language,
          includeEmojis,
          includeCallToAction,
          hashtagCount,
          idempotencyKey,
          targetLength,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMessage(data?.error || `Regeneration failed (HTTP ${res.status})`);
        setErrorCode(data?.code || 'REGENERATION_ERROR');
        return;
      }

      if (data.variations && Array.isArray(data.variations) && data.variations.length > 0) {
        const newVariation = data.variations[0];
        setVariations((prev) => {
          const next = [...prev];
          next[index] = newVariation;
          return next;
        });

        if (typeof data.creditsRemaining === 'number') {
          setCreditsRemaining(data.creditsRemaining);
        }
        if (typeof data.dailyRemaining === 'number') {
          setDailyQuota({
            limit: data.dailyLimit || 20,
            remaining: data.dailyRemaining,
            used: (data.dailyLimit || 20) - data.dailyRemaining,
          });
        }
      } else {
        setErrorMessage('Received unexpected format while regenerating caption.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Network error occurred while regenerating variation.');
    } finally {
      setRegeneratingIndex(null);
    }
  };

  const handleCopy = (variation: CaptionVariation) => {
    const fullText =
      variation.hashtags.length > 0
        ? `${variation.caption}\n\n${variation.hashtags.join(' ')}`
        : variation.caption;

    navigator.clipboard.writeText(fullText);
    setCopiedId(variation.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePerformInsert = (variation: CaptionVariation, mode: 'replace' | 'append') => {
    const hashtagsString = variation.hashtags.join(' ');
    const combinedText =
      hashtagsString.length > 0
        ? `${variation.caption}\n\n${hashtagsString}`
        : variation.caption;

    onInsert(
      {
        caption: variation.caption,
        headline: variation.headline,
        hashtags: variation.hashtags,
        hashtagsString,
        combinedText,
      },
      mode
    );

    setInsertChoiceId(null);
    onClose();
  };

  const triggerInsert = (variation: CaptionVariation) => {
    // If there is existing text in the target field, prompt user for Replace vs Append
    if (existingText && existingText.trim().length > 0) {
      setInsertChoiceId(variation.id);
    } else {
      // Empty target field -> direct insert
      handlePerformInsert(variation, 'replace');
    }
  };

  if (!isOpen) return null;

  const currentPlatformLimit = PLATFORM_LIMITS[platform]?.captionMax || 2200;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden my-auto">
        {/* MODAL HEADER */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-linear-to-r from-orange-50/50 via-white to-orange-50/30 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-2xl bg-[#F16A21] text-white shadow-md shadow-orange-500/20">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-slate-900 tracking-tight">
                  AI Caption & Hashtag Studio
                </h2>
                <span className="text-[10px] uppercase font-extrabold tracking-wider bg-orange-100 text-[#F16A21] px-2 py-0.5 rounded-full border border-orange-200">
                  Ocoya Engine
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Generate high-converting, platform-tailored captions & viral hashtags
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {creditsRemaining !== null && (
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-slate-100 rounded-full text-xs font-semibold text-slate-700 border border-slate-200">
                <Sparkles className="w-3.5 h-3.5 text-[#F16A21]" />
                <span>
                  <strong className="text-slate-900">{creditsRemaining}</strong> credits
                </span>
              </div>
            )}
            {dailyQuota && typeof dailyQuota.remaining === 'number' && (
              <div
                className={`hidden md:flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                  dailyQuota.remaining <= 3
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
                title={`Google AI Studio Free Tier: ${dailyQuota.limit} requests/day (resets at 00:00 UTC)`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    dailyQuota.remaining <= 3 ? 'bg-amber-500' : 'bg-emerald-500'
                  } animate-pulse`}
                />
                <span>
                  Daily Quota: <strong className="font-bold">{dailyQuota.remaining}/{dailyQuota.limit}</strong> left
                </span>
              </div>
            )}
            {adminOnly && (
              <div
                className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                  isAdmin
                    ? 'bg-purple-50 text-purple-800 border-purple-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
                title={isAdmin ? 'Administrator testing access granted' : 'Access restricted to administrators'}
              >
                <span className={`w-2 h-2 rounded-full ${isAdmin ? 'bg-purple-600' : 'bg-slate-400'}`} />
                <span>{isAdmin ? 'Admin Mode' : 'Admin Testing Only'}</span>
              </div>
            )}
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* MODAL BODY */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Admin-Only Testing Notice */}
          {adminOnly && isAdmin === false && (
            <div className="p-4 rounded-2xl bg-purple-50 border border-purple-200 text-purple-900 text-xs flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold text-purple-950 block mb-0.5">
                  Administrator Testing Mode Active
                </strong>
                <span>
                  The AI Caption Generator is currently in private administrator verification mode. Public workspace access will open shortly.
                </span>
              </div>
            </div>
          )}
          {/* Daily Quota Exhaustion Alert */}
          {dailyQuota && dailyQuota.remaining === 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold text-amber-950 block mb-0.5">
                  Daily Gemini Free Tier Quota Reached (20/20)
                </strong>
                <span>
                  The Google AI Studio Free Tier limit of 20 requests/day has been reached. Quota automatically resets at 00:00 UTC.
                </span>
              </div>
            </div>
          )}

          {/* Provider Warning / Alert */}
          {providerInfo && !providerInfo.configured && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold text-amber-950 block mb-0.5">
                  AI Provider Key Not Configured
                </strong>
                <span>
                  Please configure <code className="bg-amber-100 px-1 py-0.5 rounded text-amber-950 font-mono">GEMINI_API_KEY</code> or{' '}
                  <code className="bg-amber-100 px-1 py-0.5 rounded text-amber-950 font-mono">OPENAI_API_KEY</code> in your environment variables to enable generation.
                </span>
              </div>
            </div>
          )}

          {/* Error Message */}
          {errorMessage && (
            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <strong className="font-bold text-red-950 block mb-0.5">
                  {errorCode === 'AI_NOT_CONFIGURED' ? 'Provider Not Configured' : 'Generation Failed'}
                </strong>
                <span>{errorMessage}</span>
              </div>
              <button
                onClick={() => setErrorMessage(null)}
                className="text-red-400 hover:text-red-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* GENERATION CONTROLS */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Form Inputs */}
            <div className="lg:col-span-5 space-y-4">
              {/* Topic Input */}
              <div>
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                  What is this post about? <span className="text-[#F16A21]">*</span>
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. 5 tips to scale your SaaS to $10k MRR"
                  maxLength={500}
                  className="w-full px-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] transition-all font-medium"
                />
              </div>

              {/* Description / Extra Context */}
              <div>
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                  Key details & context <span className="text-slate-400 font-normal lowercase">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Mention our special 20% discount code LAUNCH20, link in bio, free shipping"
                  maxLength={2000}
                  className="w-full p-3 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] transition-all leading-relaxed"
                />
              </div>

              {/* Target Platform Selector */}
              <div>
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                  Target Platform
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {PLATFORMS.map((p) => {
                    const isSelected = platform === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handlePlatformChange(p.id)}
                        className={`flex flex-col items-center justify-center p-2 rounded-xl border text-[11px] font-bold transition-all ${
                          isSelected
                            ? 'bg-orange-50 border-[#F16A21] text-[#F16A21] shadow-xs'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <PlatformIcon platform={p.id} size={18} className="mb-1 rounded" />
                        <span className="truncate w-full text-center">{p.label.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tone & Language Selectors */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                    Tone of Voice
                  </label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value as AiTone)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] font-medium"
                  >
                    {TONES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.icon} {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                    <Languages className="w-3.5 h-3.5 text-slate-500" />
                    <span>Language</span>
                  </label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as AiLanguage)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] font-medium"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label} ({l.native})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Toggles & Options */}
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Include Emojis</span>
                  <input
                    type="checkbox"
                    checked={includeEmojis}
                    onChange={(e) => setIncludeEmojis(e.target.checked)}
                    className="rounded text-[#F16A21] focus:ring-[#F16A21] w-4 h-4 accent-[#F16A21] cursor-pointer"
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Include Call to Action</span>
                  <input
                    type="checkbox"
                    checked={includeCallToAction}
                    onChange={(e) => setIncludeCallToAction(e.target.checked)}
                    className="rounded text-[#F16A21] focus:ring-[#F16A21] w-4 h-4 accent-[#F16A21] cursor-pointer"
                  />
                </div>
                <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Hashtags Count ({hashtagCount})</span>
                  <input
                    type="range"
                    min={1}
                    max={platform === 'INSTAGRAM' ? 25 : 10}
                    value={hashtagCount}
                    onChange={(e) => setHashtagCount(parseInt(e.target.value, 10))}
                    className="w-24 accent-[#F16A21] cursor-pointer"
                  />
                </div>
              </div>

              {/* Generate Button */}
              <button
                type="button"
                onClick={handleGenerate}
                disabled={isLoading || !topic.trim() || dailyQuota?.remaining === 0 || (adminOnly && isAdmin === false)}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-[#F16A21] hover:bg-[#e05d16] disabled:opacity-50 text-white font-bold text-sm shadow-md shadow-orange-500/20 hover:shadow-lg transition-all"
              >
                {isLoading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Writing 3 Variations...</span>
                  </>
                ) : adminOnly && isAdmin === false ? (
                  <>
                    <AlertCircle className="w-4 h-4" />
                    <span>Admin Access Required</span>
                  </>
                ) : dailyQuota && dailyQuota.remaining === 0 ? (
                  <>
                    <AlertCircle className="w-4 h-4" />
                    <span>Daily Quota Reached (0/{dailyQuota.limit})</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>Generate 3 Variations</span>
                  </>
                )}
              </button>

              {dailyQuota && typeof dailyQuota.remaining === 'number' && (
                <div className="flex items-center justify-between px-1 text-[11px] text-slate-500 font-medium">
                  <span>Google Free Tier Daily:</span>
                  <span
                    className={`font-semibold ${
                      dailyQuota.remaining === 0 ? 'text-rose-600 font-bold' : 'text-slate-700'
                    }`}
                  >
                    {dailyQuota.remaining} / {dailyQuota.limit} requests left today (00:00 UTC)
                  </span>
                </div>
              )}
            </div>

            {/* Right Column: Output Variations */}
            <div className="lg:col-span-7 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#F16A21]" />
                  <span>Generated Variations {variations.length > 0 && `(${variations.length})`}</span>
                </span>
                {variations.length > 0 && (
                  <span className="text-[11px] font-semibold text-slate-500">
                    Max for {platform}: {currentPlatformLimit} chars
                  </span>
                )}
              </div>

              {/* Empty / Initial State */}
              {variations.length === 0 && !isLoading && (
                <div className="flex-1 flex flex-col items-center justify-center p-8 border-2 border-dashed border-slate-200 rounded-3xl bg-slate-50/50 text-center min-h-[340px]">
                  <div className="w-14 h-14 rounded-2xl bg-orange-100/80 flex items-center justify-center text-[#F16A21] mb-3">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-800 mb-1">No Captions Generated Yet</h4>
                  <p className="text-xs text-slate-500 max-w-sm mb-4">
                    Enter your topic on the left and select your tone. The AI engine will create 3 tailored variations with targeted hashtags.
                  </p>
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-400 bg-white px-3 py-1.5 rounded-full border border-slate-200">
                    <span>💡 Tip: Urdu, Arabic, Spanish, French & German supported</span>
                  </div>
                </div>
              )}

              {/* Loading Skeleton */}
              {isLoading && (
                <div className="flex-1 flex flex-col items-center justify-center p-8 border border-slate-200 rounded-3xl bg-slate-50/50 min-h-[340px] space-y-4">
                  <div className="relative">
                    <div className="w-16 h-16 rounded-3xl bg-[#F16A21]/10 flex items-center justify-center text-[#F16A21]">
                      <Sparkles className="w-8 h-8 animate-spin" />
                    </div>
                  </div>
                  <div className="text-center">
                    <h4 className="text-sm font-bold text-slate-900">Crafting Engaging Content</h4>
                    <p className="text-xs text-slate-500 mt-1">
                      Analyzing {platform} viral patterns and generating 3 tailored variations...
                    </p>
                  </div>
                  <div className="w-48 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div className="w-full h-full bg-[#F16A21] rounded-full animate-pulse" />
                  </div>
                </div>
              )}

              {/* Variations List */}
              {variations.length > 0 && !isLoading && (
                <div className="space-y-4 overflow-y-auto max-h-[500px] pr-1">
                  {variations.map((v, index) => {
                    const isUrduOrArabic = language === 'URDU' || language === 'ARABIC';
                    const isOverLimit = v.characterCount > currentPlatformLimit;
                    const isCopied = copiedId === v.id;
                    const isSelectingInsertMode = insertChoiceId === v.id;
                    const isRegeneratingThis = regeneratingIndex === index;
                    const lengthType = v.lengthType || (index === 0 ? 'SHORT' : index === 1 ? 'MEDIUM' : 'LONG');

                    return (
                      <div
                        key={v.id || index}
                        className={`p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs hover:border-orange-200 hover:shadow-sm transition-all space-y-3 relative overflow-hidden ${
                          isRegeneratingThis ? 'ring-2 ring-orange-300' : ''
                        }`}
                      >
                        {/* Regenerating Overlay */}
                        {isRegeneratingThis && (
                          <div className="absolute inset-0 z-20 bg-white/80 backdrop-blur-xs rounded-2xl flex items-center justify-center gap-2.5">
                            <RefreshCw className="w-5 h-5 text-[#F16A21] animate-spin" />
                            <span className="text-xs font-bold text-slate-800">
                              Regenerating {lengthType} variation...
                            </span>
                          </div>
                        )}

                        {/* Variation Header */}
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded-md">
                              Option {index + 1}
                            </span>
                            {/* SHORT / MEDIUM / LONG Badge */}
                            <span
                              className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                                lengthType === 'SHORT'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : lengthType === 'MEDIUM'
                                  ? 'bg-purple-50 text-purple-700 border-purple-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {lengthType}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[11px] font-bold ${
                                isOverLimit ? 'text-red-600' : 'text-slate-500'
                              }`}
                              title={`${v.characterCount} characters in caption`}
                            >
                              {v.characterCount} chars {currentPlatformLimit < 10000 ? `/ ${currentPlatformLimit}` : ''}
                            </span>
                          </div>
                        </div>

                        {/* Caption Text */}
                        <div
                          dir={isUrduOrArabic ? 'rtl' : 'ltr'}
                          className={`text-sm text-slate-800 whitespace-pre-wrap leading-relaxed ${
                            isUrduOrArabic ? 'font-serif text-right text-base leading-loose' : 'font-sans'
                          }`}
                        >
                          {v.caption}
                        </div>

                        {/* Hashtags */}
                        {v.hashtags && v.hashtags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {v.hashtags.map((tag, tagIdx) => (
                              <button
                                key={tagIdx}
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(tag);
                                  setCopiedId(`${v.id}_${tagIdx}`);
                                  setTimeout(() => setCopiedId(null), 1500);
                                }}
                                title="Click to copy hashtag"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F16A21] bg-orange-50 hover:bg-orange-100 border border-orange-200/70 px-2 py-0.5 rounded-lg transition-colors"
                              >
                                <span>{tag}</span>
                                {copiedId === `${v.id}_${tagIdx}` && (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                )}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Action Buttons */}
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleCopy(v)}
                              disabled={isRegeneratingThis}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span className="text-emerald-700 font-bold">Copied!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleRegenerateVariation(v, index)}
                              disabled={isLoading || regeneratingIndex !== null}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-orange-50 hover:border-orange-200 text-slate-700 hover:text-[#F16A21] text-xs font-semibold transition-colors disabled:opacity-50"
                              title={`Regenerate ${lengthType} variation`}
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  isRegeneratingThis ? 'animate-spin text-[#F16A21]' : 'text-slate-500'
                                }`}
                              />
                              <span>{isRegeneratingThis ? 'Regenerating...' : 'Regenerate'}</span>
                            </button>
                          </div>

                          {/* Insert / Overwrite Popover */}
                          {isSelectingInsertMode ? (
                            <div className="flex items-center gap-1.5 animate-in fade-in zoom-in-95 duration-150">
                              <span className="text-[11px] font-bold text-slate-600 hidden sm:inline">
                                Existing text detected:
                              </span>
                              <button
                                type="button"
                                onClick={() => handlePerformInsert(v, 'replace')}
                                className="px-2.5 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-xs transition-colors"
                              >
                                Replace
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePerformInsert(v, 'append')}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shadow-xs transition-colors"
                              >
                                Append
                              </button>
                              <button
                                type="button"
                                onClick={() => setInsertChoiceId(null)}
                                className="p-1 text-slate-400 hover:text-slate-600"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => triggerInsert(v)}
                              disabled={isRegeneratingThis}
                              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F16A21] hover:bg-[#e05d16] text-white text-xs font-bold shadow-xs hover:shadow-sm transition-all disabled:opacity-50"
                            >
                              <span>Use in Post</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* MODAL FOOTER */}
        <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-slate-400" />
            <span>AI generates 3 distinct lengths: SHORT (50–150 chars), MEDIUM (150–400 chars), and LONG (400–900 chars).</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
