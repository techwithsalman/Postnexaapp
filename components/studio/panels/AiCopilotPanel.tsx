'use client';

import React, { useState } from 'react';
import {
  Sparkles,
  Wand2,
  Type,
  Image as ImageIcon,
  Loader2,
  Check,
  RotateCcw,
  Languages,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Zap,
  Crown,
  Download,
  Send,
  PlusCircle,
  Upload,
  X,
  Info,
  ShieldAlert,
} from 'lucide-react';
import {
  CopilotPlatform,
  CopilotStyle,
  DesignConcept,
  TextTransformType,
  VipAspectRatio,
  VipQualityTier,
} from '@/lib/ai/studio-copilot-types';
import { BrandKitDetail, SOCIAL_PRESETS } from '@/lib/studio/fabric-types';
import { BACKGROUND_REMOVAL_EVALUATION, removeBackgroundClientSide } from '@/lib/studio/background-removal';
import ConceptThumbnail from '@/components/studio/ConceptThumbnail';

interface AiCopilotPanelProps {
  activeObject: any | null;
  onApplyConcept: (concept: DesignConcept) => void;
  onUpdateText: (newText: string) => void;
  onReplaceImage: (newUrl: string) => void;
  onInsertImage?: (newUrl: string) => void;
  brandKit?: BrandKitDetail | null;
  currentPlatform?: string;
  canvasWidth?: number;
  canvasHeight?: number;
}

export default function AiCopilotPanel({
  activeObject,
  onApplyConcept,
  onUpdateText,
  onReplaceImage,
  onInsertImage,
  brandKit,
  currentPlatform = 'INSTAGRAM_POST',
  canvasWidth = 1080,
  canvasHeight = 1080,
}: AiCopilotPanelProps) {
  // Mode selection: VIP AI Poster (Raster) vs Canvas (Editable Fabric.js) vs Smart Text vs Remove BG
  const [activeSubTab, setActiveSubTab] = useState<'vip-post' | 'design' | 'text' | 'bg'>('vip-post');

  // Generator Sub-Mode: Free Cloudflare Phoenix (Hybrid AI + Editable Text) vs VIP Gemini (Gated)
  const [generatorMode, setGeneratorMode] = useState<'free-cloudflare' | 'vip-gemini'>('free-cloudflare');
  const [freeModelChoice, setFreeModelChoice] = useState<'leonardo-phoenix' | 'flux-schnell'>('leonardo-phoenix');

  // ==========================================
  // Free Cloudflare AI Generator State
  // ==========================================
  const [freeQuota, setFreeQuota] = useState<{
    phoenixImagesUsedToday: number;
    phoenixMaxAllowed: number;
    totalNeuronsUsedToday: number;
    freeNeuronsLimit: number;
    remainingNeuronsToday: number;
    isQuotaExhausted: boolean;
    isUpstreamExhausted?: boolean;
    upstreamMessage?: string;
  }>({
    phoenixImagesUsedToday: 0,
    phoenixMaxAllowed: 4,
    totalNeuronsUsedToday: 0,
    freeNeuronsLimit: 10000,
    remainingNeuronsToday: 10000,
    isQuotaExhausted: false,
    isUpstreamExhausted: false,
  });
  const [isGeneratingFree, setIsGeneratingFree] = useState(false);
  const [freeError, setFreeError] = useState<string | null>(null);
  const [isFreeAdminRestricted, setIsFreeAdminRestricted] = useState(false);
  const [freeResult, setFreeResult] = useState<{
    backdropUrl: string;
    mediaAssetId?: string;
    fabricSchema?: any;
    aspectRatio?: string;
    modelUsed?: string;
    prompt?: string;
  } | null>(null);

  // Fetch free quota on mount
  React.useEffect(() => {
    fetch('/api/studio/free-post/generate')
      .then(async (res) => {
        if (res.status === 403) {
          setIsFreeAdminRestricted(true);
          return null;
        }
        return res.ok ? res.json() : null;
      })
      .then((data) => {
        if (data && data.success) {
          setIsFreeAdminRestricted(false);
          setFreeQuota({
            phoenixImagesUsedToday: data.phoenixImagesUsedToday || 0,
            phoenixMaxAllowed: data.phoenixMaxAllowed || 4,
            totalNeuronsUsedToday: data.totalNeuronsUsedToday || 0,
            freeNeuronsLimit: data.freeNeuronsLimit || 10000,
            remainingNeuronsToday: data.remainingNeuronsToday ?? 10000,
            isQuotaExhausted: !!data.isQuotaExhausted,
            isUpstreamExhausted: !!data.isUpstreamExhausted,
            upstreamMessage: data.upstreamMessage,
          });
        } else if (data?.isRestricted || data?.code === 'FEATURE_RESTRICTED_SUPER_ADMIN_ONLY') {
          setIsFreeAdminRestricted(true);
        }
      })
      .catch(() => {});
  }, []);

  // ==========================================
  // 0. VIP Image Post Generator State
  // ==========================================
  const [vipPrompt, setVipPrompt] = useState(
    'Create a modern Instagram post for PostNexa using orange, white and dark navy colors. Headline: Grow Your Brand with PostNexa. Add a Get Started Today button. Clean professional design.'
  );
  const [vipAspectRatio, setVipAspectRatio] = useState<VipAspectRatio>('1:1');
  const [vipQualityTier, setVipQualityTier] = useState<VipQualityTier>('flash');
  const [vipLogoBase64, setVipLogoBase64] = useState<string | null>(null);
  const [vipLogoName, setVipLogoName] = useState<string | null>(null);
  const [isGeneratingVip, setIsGeneratingVip] = useState(false);
  const [vipResult, setVipResult] = useState<{
    imageUrl: string;
    mediaAssetId?: string;
    aspectRatio?: string;
    modelUsed?: string;
    prompt?: string;
  } | null>(null);
  const [vipError, setVipError] = useState<string | null>(null);
  const [isVipGated, setIsVipGated] = useState<boolean>(false);
  const [saveMediaToast, setSaveMediaToast] = useState(false);

  // ==========================================
  // 1. Prompt-to-Design State (Editable Canvas)
  // ==========================================
  const [prompt, setPrompt] = useState('');
  const [selectedPlatform, setSelectedPlatform] = useState<CopilotPlatform>(
    (currentPlatform as CopilotPlatform) || 'INSTAGRAM_POST'
  );
  const [selectedStyle, setSelectedStyle] = useState<CopilotStyle>('BOLD');
  const [useBrandKit, setUseBrandKit] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedConcepts, setGeneratedConcepts] = useState<DesignConcept[]>([]);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [generationSlow, setGenerationSlow] = useState(false);

  // ==========================================
  // 2. Smart Text Tools State
  // ==========================================
  const [textActionLoading, setTextActionLoading] = useState<string | null>(null);
  const [targetLanguage, setTargetLanguage] = useState('Spanish');
  const [textTransformError, setTextTransformError] = useState<string | null>(null);

  // ==========================================
  // 3. Background Tool State
  // ==========================================
  const [bgTolerance, setBgTolerance] = useState<number>(35);
  const [isRemovingBg, setIsRemovingBg] = useState(false);
  const [bgError, setBgError] = useState<string | null>(null);

  const isTextSelected =
    activeObject &&
    (activeObject.type === 'textbox' || activeObject.type === 'text' || activeObject.type === 'i-text');

  const isImageSelected = activeObject && activeObject.type === 'image';

  // Quick prompt inspirations for VIP Poster
  const vipPromptInspirations = [
    'Create a modern Instagram post for PostNexa using orange, white and dark navy colors. Headline: Grow Your Brand with PostNexa. Add a Get Started Today button. Clean professional design.',
    'Sleek obsidian dark mode SaaS launch with 3D glowing dashboard metrics, glossy specular highlights, and electric orange button.',
    'High-converting social media marketing poster featuring omni-channel publishing graph, 5-star rating pill, and clean typography.',
    'Futuristic AI visual copilot announcement with floating holographic social icons, neon glow, and modern minimalist composition.',
  ];

  // Quick prompt inspirations for Canvas Layouts
  const promptInspirations = [
    'Black & gold luxury promotional post for a digital marketing agency',
    'Modern tech SaaS feature announcement with dark background and orange badge',
    'Clean minimalist quote card with serif editorial typography',
    'Urgent weekend flash sale offering 50% discount sitewide',
  ];

  // ==========================================
  // ACTION: Generate Free Cloudflare AI Post (Hybrid)
  // ==========================================
  const handleGenerateFreePost = async () => {
    if (!vipPrompt.trim()) return;

    setIsGeneratingFree(true);
    setFreeError(null);

    try {
      const res = await fetch('/api/studio/free-post/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: vipPrompt.trim(),
          aspectRatio: vipAspectRatio,
          modelChoice: freeModelChoice,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 403 || data.code === 'FEATURE_RESTRICTED_SUPER_ADMIN_ONLY') {
          setIsFreeAdminRestricted(true);
        }
        if (res.status === 429 || data.code === 'CF_UPSTREAM_QUOTA_EXHAUSTED' || data.isUpstreamExhausted) {
          if (data.quota) {
            setFreeQuota({
              phoenixImagesUsedToday: data.quota.phoenixImagesUsedToday || 0,
              phoenixMaxAllowed: data.quota.phoenixMaxAllowed || 4,
              totalNeuronsUsedToday: data.quota.totalNeuronsUsedToday || 0,
              freeNeuronsLimit: data.quota.freeNeuronsLimit || 10000,
              remainingNeuronsToday: 0,
              isQuotaExhausted: true,
              isUpstreamExhausted: true,
              upstreamMessage:
                data.quota.upstreamMessage ||
                "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC.",
            });
          } else {
            setFreeQuota((prev) => ({
              ...prev,
              remainingNeuronsToday: 0,
              isQuotaExhausted: true,
              isUpstreamExhausted: true,
              upstreamMessage:
                "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC.",
            }));
          }
        }
        throw new Error(data.error || 'Failed to generate Free AI image.');
      }

      setFreeResult({
        backdropUrl: data.backdropUrl,
        mediaAssetId: data.mediaAssetId,
        fabricSchema: data.fabricSchema,
        aspectRatio: data.aspectRatio,
        modelUsed: data.modelUsed,
        prompt: data.prompt,
      });

      if (data.quota) {
        setFreeQuota({
          phoenixImagesUsedToday: data.quota.phoenixImagesUsedToday || 0,
          phoenixMaxAllowed: data.quota.phoenixMaxAllowed || 4,
          totalNeuronsUsedToday: data.quota.totalNeuronsUsedToday || 0,
          freeNeuronsLimit: data.quota.freeNeuronsLimit || 10000,
          remainingNeuronsToday: data.quota.remainingNeuronsToday ?? 10000,
          isQuotaExhausted: !!data.quota.isQuotaExhausted,
          isUpstreamExhausted: !!data.quota.isUpstreamExhausted,
          upstreamMessage: data.quota.upstreamMessage,
        });
      }
    } catch (err: any) {
      console.error('Free AI Generation Error:', err);
      setFreeError(err.message || 'Generation failed.');
    } finally {
      setIsGeneratingFree(false);
    }
  };

  const handleApplyFreeToCanvas = () => {
    if (!freeResult?.fabricSchema) return;
    onApplyConcept({
      id: `cf-hybrid-${Date.now()}`,
      name: `Free AI Post (${freeModelChoice === 'leonardo-phoenix' ? 'Leonardo Phoenix' : 'FLUX'})`,
      description: 'Cloudflare AI visual backdrop with 100% editable Fabric.js typography & CTA layers',
      canvasData: freeResult.fabricSchema,
      thumbnailUrl: freeResult.backdropUrl,
    });
  };

  const handleDownloadFreePng = () => {
    if (!freeResult?.backdropUrl) return;
    const a = document.createElement('a');
    a.href = freeResult.backdropUrl;
    a.download = `postnexa-free-post-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // ==========================================
  // ACTION 0: Generate VIP AI Poster (Raster)
  // ==========================================
  const handleGenerateVipPost = async () => {
    if (!vipPrompt.trim()) return;

    setIsGeneratingVip(true);
    setVipError(null);
    setIsVipGated(false);

    try {
      const res = await fetch('/api/studio/vip-post/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: vipPrompt.trim(),
          aspectRatio: vipAspectRatio,
          qualityTier: vipQualityTier,
          logoBase64: vipLogoBase64,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.gated) {
          setIsVipGated(true);
        }
        throw new Error(data.error || 'Failed to generate VIP image.');
      }

      setVipResult({
        imageUrl: data.dataUrl || data.url,
        mediaAssetId: data.mediaAssetId,
        aspectRatio: data.aspectRatio,
        modelUsed: data.modelUsed,
        prompt: data.prompt,
      });
    } catch (err: any) {
      console.error('VIP Image Generation Error:', err);
      setVipError(err.message || 'Generation failed.');
    } finally {
      setIsGeneratingVip(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setVipError('Logo/reference image must be under 5MB.');
      return;
    }

    setVipLogoName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      setVipLogoBase64(event.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadVipPng = () => {
    if (!vipResult?.imageUrl) return;
    const a = document.createElement('a');
    a.href = vipResult.imageUrl;
    a.download = `postnexa-vip-poster-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCreatePost = () => {
    if (!vipResult?.imageUrl) return;
    try {
      localStorage.setItem(
        'postnexa_composer_initial_draft',
        JSON.stringify({
          masterCaption: `🚀 Grow Your Brand with PostNexa! Unified social publishing across Instagram, TikTok, and Meta.\n\n#PostNexa #SocialMediaMarketing #Growth #SaaS`,
          selectedMediaUrl: vipResult.imageUrl,
          selectedMediaId: vipResult.mediaAssetId,
        })
      );
    } catch {}
    window.open('/create-post', '_blank');
  };

  const handleSaveToMedia = () => {
    setSaveMediaToast(true);
    setTimeout(() => setSaveMediaToast(false), 3000);
  };

  const handleInsertToCanvas = () => {
    if (!vipResult?.imageUrl) return;
    if (onInsertImage) {
      onInsertImage(vipResult.imageUrl);
    } else {
      onReplaceImage(vipResult.imageUrl);
    }
  };

  // ==========================================
  // ACTION 1: Generate 3 Concepts via Gemini
  // ==========================================
  const handleGenerateDesign = async () => {
    if (!prompt.trim()) return;

    setIsGenerating(true);
    setGenerationError(null);
    setGenerationSlow(false);

    const dims = SOCIAL_PRESETS[selectedPlatform] || { width: 1080, height: 1080 };
    const controller = new AbortController();
    const FRONTEND_TIMEOUT_MS = 27_000;
    const SLOW_HINT_MS = 15_000;

    const timeoutId = setTimeout(() => controller.abort(), FRONTEND_TIMEOUT_MS);
    const slowHintId = setTimeout(() => setGenerationSlow(true), SLOW_HINT_MS);

    try {
      const res = await fetch('/api/studio/copilot/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          platform: selectedPlatform,
          style: selectedStyle,
          useBrandKit,
          brandKit: useBrandKit ? brandKit : null,
          targetWidth: dims.width,
          targetHeight: dims.height,
        }),
        signal: controller.signal,
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate design concepts.');
      }

      setGeneratedConcepts(data.concepts || []);
    } catch (err: any) {
      console.error('Design generation error:', err);
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setGenerationError(
          'Generation timed out after 27 seconds. The AI is under heavy load — please try a shorter prompt or try again in a moment.'
        );
      } else {
        setGenerationError(err.message || 'Generation failed. Please try again.');
      }
    } finally {
      clearTimeout(timeoutId);
      clearTimeout(slowHintId);
      setIsGenerating(false);
      setGenerationSlow(false);
    }
  };

  // ==========================================
  // ACTION 2: Smart Text Transformation
  // ==========================================
  const handleTransformText = async (action: TextTransformType) => {
    if (!isTextSelected || !activeObject.text) return;

    setTextActionLoading(action);
    setTextTransformError(null);

    try {
      const res = await fetch('/api/studio/copilot/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: activeObject.text,
          action,
          targetLanguage: action === 'TRANSLATE' ? targetLanguage : undefined,
          platform: selectedPlatform,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to transform text.');
      }

      if (data.transformedText) {
        onUpdateText(data.transformedText);
      }
    } catch (err: any) {
      console.error('Text transform error:', err);
      setTextTransformError(err.message || 'Action failed.');
    } finally {
      setTextActionLoading(null);
    }
  };

  // ==========================================
  // ACTION 3: Remove Background Client-Side
  // ==========================================
  const handleRemoveBackground = async () => {
    if (!isImageSelected) return;

    const src = activeObject.getSrc ? activeObject.getSrc() : activeObject.src;
    if (!src) return;

    setIsRemovingBg(true);
    setBgError(null);

    try {
      const transparentDataUrl = await removeBackgroundClientSide(src, {
        tolerance: bgTolerance,
      });

      onReplaceImage(transparentDataUrl);
    } catch (err: any) {
      console.error('Background removal error:', err);
      setBgError(err.message || 'Background removal failed.');
    } finally {
      setIsRemovingBg(false);
    }
  };

  return (
    <div className="p-4 space-y-5 select-none">
      {/* Header */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-orange-400" />
            <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">AI Visual Studio</h3>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-400 border border-orange-500/20 font-bold flex items-center gap-1">
            <Crown className="w-2.5 h-2.5 text-amber-400" />
            Gemini 3.1
          </span>
        </div>
        <p className="text-xs text-slate-400">Generate VIP raster posters or design editable canvas templates.</p>
      </div>

      {/* Copilot Tabs */}
      <div className="grid grid-cols-4 p-1 bg-slate-950 rounded-xl border border-slate-800 text-[11px] gap-0.5">
        <button
          onClick={() => setActiveSubTab('vip-post')}
          className={`py-1.5 rounded-lg font-bold transition-all flex items-center justify-center gap-1 ${
            activeSubTab === 'vip-post'
              ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Crown className="w-3 h-3 text-amber-200" />
          <span>VIP Post</span>
        </button>
        <button
          onClick={() => setActiveSubTab('design')}
          className={`py-1.5 rounded-lg font-bold transition-all flex items-center justify-center gap-1 ${
            activeSubTab === 'design'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Wand2 className="w-3 h-3" />
          <span>Canvas</span>
        </button>
        <button
          onClick={() => setActiveSubTab('text')}
          className={`py-1.5 rounded-lg font-bold transition-all flex items-center justify-center gap-1 ${
            activeSubTab === 'text'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Type className="w-3 h-3" />
          <span>Text</span>
        </button>
        <button
          onClick={() => setActiveSubTab('bg')}
          className={`py-1.5 rounded-lg font-bold transition-all flex items-center justify-center gap-1 ${
            activeSubTab === 'bg'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ImageIcon className="w-3 h-3" />
          <span>BG</span>
        </button>
      </div>

      {/* ========================================== */}
      {/* TAB 0: AI POST GENERATOR (FREE + VIP)       */}
      {/* ========================================== */}
      {activeSubTab === 'vip-post' && (
        <div className="space-y-4">
          {/* Mode Switcher: 100% Free Cloudflare vs VIP Gemini Preview */}
          <div className="grid grid-cols-2 p-1 bg-slate-950 rounded-xl border border-slate-800 text-xs gap-1">
            <button
              type="button"
              onClick={() => setGeneratorMode('free-cloudflare')}
              className={`py-2 px-2 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 ${
                generatorMode === 'free-cloudflare'
                  ? 'bg-gradient-to-r from-orange-500 to-amber-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-amber-200" />
              <span>⚡ Free AI (Cloudflare)</span>
            </button>
            <button
              type="button"
              onClick={() => setGeneratorMode('vip-gemini')}
              className={`py-2 px-2 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 ${
                generatorMode === 'vip-gemini'
                  ? 'bg-gradient-to-r from-amber-600 to-orange-700 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Crown className="w-3.5 h-3.5 text-amber-200" />
              <span>👑 VIP (Gemini)</span>
            </button>
          </div>

          {/* ------------------------------------------ */}
          {/* SUB-MODE A: FREE CLOUDFLARE AI GENERATOR   */}
          {/* ------------------------------------------ */}
          {generatorMode === 'free-cloudflare' && (
            <div className="space-y-4">
              {/* Daily Free Allowance Quota Tracker */}
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-slate-200">
                    <Zap className="w-3.5 h-3.5 text-amber-400" />
                    <span>Cloudflare Free Daily Allowance</span>
                  </div>
                  {freeQuota.isUpstreamExhausted ? (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20 font-bold">
                      Quota Exhausted
                    </span>
                  ) : (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold">
                      0 Credits • 100% Free
                    </span>
                  )}
                </div>

                {freeQuota.isUpstreamExhausted ? (
                  <div className="p-2.5 bg-red-500/10 border border-red-500/30 rounded-lg text-[11px] text-red-300 leading-snug flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-red-200">Cloudflare's free AI quota is exhausted.</div>
                      <div className="text-[10px] text-red-400/90 mt-0.5">
                        Please try again after the daily reset at 00:00 UTC. Paid overage is strictly blocked.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        {freeModelChoice === 'leonardo-phoenix'
                          ? `Account: ${freeQuota.phoenixImagesUsedToday} / ${freeQuota.phoenixMaxAllowed} Leonardo Images today`
                          : `Account: ${freeQuota.totalNeuronsUsedToday} / ${freeQuota.freeNeuronsLimit} Neurons used`}
                      </span>
                      <span className="font-semibold text-slate-300">
                        {freeQuota.isQuotaExhausted
                          ? '0 free remaining'
                          : `${Math.max(0, freeQuota.phoenixMaxAllowed - freeQuota.phoenixImagesUsedToday)} free remaining (est.)`}
                      </span>
                    </div>
                    {/* Progress Bar */}
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-500 ${
                          freeQuota.isQuotaExhausted ? 'bg-red-500' : 'bg-gradient-to-r from-emerald-500 to-amber-500'
                        }`}
                        style={{
                          width: `${
                            freeQuota.isQuotaExhausted
                              ? 100
                              : Math.min(
                                  100,
                                  (freeQuota.phoenixImagesUsedToday / freeQuota.phoenixMaxAllowed) * 100
                                )
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="text-[10px] text-slate-400 flex items-center justify-between pt-0.5 border-t border-slate-800/80">
                  <span>Resets daily at 00:00 UTC</span>
                  <span className="text-amber-400/90 font-medium">Paid overage strictly blocked</span>
                </div>
              </div>

              {/* Free Model Selector */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                  <span>AI Model Engine</span>
                  <span className="text-[10px] text-emerald-400 font-semibold">100% Free Tier</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFreeModelChoice('leonardo-phoenix')}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      freeModelChoice === 'leonardo-phoenix'
                        ? 'border-orange-500 bg-orange-500/10 text-white'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold text-xs text-orange-400">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Leonardo Phoenix</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1 leading-snug">
                      Premium 3D & isometric graphics (4/day, 2,370 neurons)
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFreeModelChoice('flux-schnell')}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      freeModelChoice === 'flux-schnell'
                        ? 'border-orange-500 bg-orange-500/10 text-white'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold text-xs text-amber-400">
                      <Zap className="w-3.5 h-3.5" />
                      <span>FLUX.1 Schnell</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1 leading-snug">
                      Ultra-fast flow diffusion (172/day, 58 neurons)
                    </div>
                  </button>
                </div>
              </div>

              {/* Target Aspect Ratio */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Target Aspect Ratio
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: '1:1', label: '1:1 Square', sub: '1080×1080' },
                    { id: '4:5', label: '4:5 Portrait', sub: '1080×1350' },
                    { id: '9:16', label: '9:16 Story', sub: '1080×1920' },
                  ].map((ratio) => (
                    <button
                      key={ratio.id}
                      type="button"
                      onClick={() => setVipAspectRatio(ratio.id as VipAspectRatio)}
                      className={`py-2 px-2 rounded-xl border text-center transition-all ${
                        vipAspectRatio === ratio.id
                          ? 'border-orange-500 bg-orange-500/15 text-white font-bold'
                          : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs">{ratio.label}</div>
                      <div className="text-[9px] text-slate-400">{ratio.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Prompt Input */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Describe Your Vision
                </label>
                <textarea
                  rows={3}
                  value={vipPrompt}
                  onChange={(e) => setVipPrompt(e.target.value)}
                  placeholder="e.g. Create a modern Instagram post for PostNexa using orange, white and dark navy colors..."
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-orange-500/60 leading-relaxed resize-none"
                />
              </div>

              {/* Quick Prompts */}
              <div className="space-y-1">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Quick Prompts:</span>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                  {vipPromptInspirations.map((text, idx) => (
                    <button
                      key={idx}
                      onClick={() => setVipPrompt(text)}
                      className="text-[10px] px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors truncate max-w-full text-left"
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>

              {/* Admin Restriction Notice Banner */}
              {isFreeAdminRestricted && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300 flex items-start gap-2 leading-relaxed">
                  <ShieldAlert className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Admin Rollout:</span> PostNexa Free AI Image Generator is currently restricted to verified Super Administrators during initial live rollout.
                  </div>
                </div>
              )}

              {/* Error display */}
              {freeError && !isFreeAdminRestricted && (
                <div className="p-2.5 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span className="leading-snug">{freeError}</span>
                </div>
              )}

              {/* Generate Button */}
              <button
                type="button"
                onClick={handleGenerateFreePost}
                disabled={
                  isGeneratingFree ||
                  !vipPrompt.trim() ||
                  freeQuota.isQuotaExhausted ||
                  freeQuota.isUpstreamExhausted ||
                  isFreeAdminRestricted
                }
                className="w-full py-2.5 rounded-xl font-bold text-xs bg-gradient-to-r from-orange-500 via-orange-600 to-amber-600 hover:from-orange-400 hover:to-amber-500 text-white shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isGeneratingFree ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating Visual Backdrop with {freeModelChoice === 'leonardo-phoenix' ? 'Leonardo' : 'FLUX'}...</span>
                  </>
                ) : isFreeAdminRestricted ? (
                  <>
                    <ShieldAlert className="w-4 h-4 text-amber-300" />
                    <span>Restricted to Super Admin During Rollout</span>
                  </>
                ) : freeQuota.isUpstreamExhausted ? (
                  <>
                    <AlertCircle className="w-4 h-4 text-red-300" />
                    <span>Cloudflare Free Quota Exhausted (Resets at 00:00 UTC)</span>
                  </>
                ) : freeQuota.isQuotaExhausted ? (
                  <>
                    <AlertCircle className="w-4 h-4 text-red-300" />
                    <span>Daily Free Limit Reached (4/4 used today)</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4 text-amber-200" />
                    <span>Generate Free AI Post (0 Credits • 100% Free)</span>
                  </>
                )}
              </button>

              {/* Free Result Container */}
              {freeResult && (
                <div className="pt-2 space-y-3 border-t border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-300">Generated Hybrid Result</span>
                    <span className="text-[10px] px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full font-bold">
                      {freeResult.aspectRatio || vipAspectRatio} • {freeModelChoice === 'leonardo-phoenix' ? 'Phoenix 1.0' : 'FLUX Schnell'}
                    </span>
                  </div>

                  {/* Backdrop Preview */}
                  <div className="relative rounded-xl overflow-hidden border border-slate-700 shadow-2xl bg-slate-950 flex items-center justify-center">
                    <img
                      src={freeResult.backdropUrl}
                      alt="Generated Visual Backdrop"
                      className="w-full h-auto object-contain max-h-72"
                    />
                    <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/60 backdrop-blur-md rounded text-[10px] text-slate-200 border border-white/10 font-medium">
                      AI Backdrop
                    </div>
                  </div>

                  {/* Action Toolbar */}
                  <div className="grid grid-cols-2 gap-2">
                    {/* Primary Action: Apply to Canvas with 100% Editable Fabric Layers */}
                    <button
                      type="button"
                      onClick={handleApplyFreeToCanvas}
                      className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-1.5 col-span-2"
                    >
                      <Sparkles className="w-4 h-4 text-amber-200" />
                      <span>Apply to Canvas (Editable Text & CTA)</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadFreePng}
                      className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-orange-400" />
                      <span>Download PNG</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSaveToMedia}
                      className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{saveMediaToast ? 'Saved!' : 'Save to Media'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!freeResult?.backdropUrl) return;
                        try {
                          localStorage.setItem(
                            'postnexa_composer_initial_draft',
                            JSON.stringify({
                              masterCaption: `🚀 Grow Your Brand with PostNexa! Unified social publishing across Instagram, TikTok, and Meta.\n\n#PostNexa #SocialMediaMarketing #Growth #SaaS`,
                              selectedMediaUrl: freeResult.backdropUrl,
                              selectedMediaId: freeResult.mediaAssetId,
                            })
                          );
                        } catch {}
                        window.open('/create-post', '_blank');
                      }}
                      className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors flex items-center justify-center gap-1.5 col-span-2"
                    >
                      <Send className="w-3.5 h-3.5 text-orange-400" />
                      <span>1-Click Create Social Post</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ------------------------------------------ */}
          {/* SUB-MODE B: VIP GEMINI AI GENERATOR (GATED) */}
          {/* ------------------------------------------ */}
          {generatorMode === 'vip-gemini' && (
            <div className="space-y-4">
              {/* Quality Tier Selector */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                  <span>Model Tier</span>
                  <span className="text-[10px] text-amber-400 font-semibold">
                    {vipQualityTier === 'pro' ? '6 Credits' : '3 Credits'}
                  </span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVipQualityTier('flash')}
                    className={`p-2 rounded-xl border text-left transition-all ${
                      vipQualityTier === 'flash'
                        ? 'border-orange-500 bg-orange-500/10 text-white'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold text-xs text-orange-400">
                      <Zap className="w-3 h-3" />
                      <span>Flash Image</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Fast, high-impact ($0.067/img)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVipQualityTier('pro')}
                    className={`p-2 rounded-xl border text-left transition-all ${
                      vipQualityTier === 'pro'
                        ? 'border-amber-500 bg-amber-500/10 text-white'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold text-xs text-amber-400">
                      <Crown className="w-3 h-3" />
                      <span>Pro VIP Tier</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Studio 3D & typography ($0.134/img)</div>
                  </button>
                </div>
              </div>

              {/* Target Aspect Ratio */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Target Aspect Ratio
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: '1:1', label: '1:1 Square', sub: '1080×1080' },
                    { id: '4:5', label: '4:5 Portrait', sub: '1080×1350' },
                    { id: '9:16', label: '9:16 Story', sub: '1080×1920' },
                  ].map((ratio) => (
                    <button
                      key={ratio.id}
                      type="button"
                      onClick={() => setVipAspectRatio(ratio.id as VipAspectRatio)}
                      className={`py-2 px-2 rounded-xl border text-center transition-all ${
                        vipAspectRatio === ratio.id
                          ? 'border-orange-500 bg-orange-500/15 text-white font-bold'
                          : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs">{ratio.label}</div>
                      <div className="text-[9px] text-slate-400">{ratio.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Describe Your Vision */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Describe Your Vision
                </label>
                <textarea
                  rows={3}
                  value={vipPrompt}
                  onChange={(e) => setVipPrompt(e.target.value)}
                  placeholder="e.g. Create a modern Instagram post for PostNexa using orange, white and dark navy colors..."
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-orange-500/60 leading-relaxed resize-none"
                />
              </div>

              {/* Quick Prompts */}
              <div className="space-y-1">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Quick Prompts:</span>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                  {vipPromptInspirations.map((text, idx) => (
                    <button
                      key={idx}
                      onClick={() => setVipPrompt(text)}
                      className="text-[10px] px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors truncate max-w-full text-left"
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Logo / Reference Asset Upload */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                  <span>Attach Brand Logo / Reference</span>
                  <span className="text-[10px] text-slate-400 font-normal">Optional</span>
                </label>
                {vipLogoBase64 ? (
                  <div className="flex items-center justify-between p-2 rounded-xl bg-slate-900 border border-slate-800">
                    <div className="flex items-center gap-2 truncate">
                      <img src={vipLogoBase64} alt="Brand Logo" className="w-8 h-8 rounded object-contain bg-slate-950 p-1 border border-slate-800" />
                      <span className="text-xs text-slate-300 truncate">{vipLogoName || 'Uploaded Asset'}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setVipLogoBase64(null);
                        setVipLogoName(null);
                      }}
                      className="p-1 text-slate-400 hover:text-red-400 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-slate-800 hover:border-slate-700 bg-slate-900/40 text-slate-400 hover:text-slate-300 cursor-pointer transition-colors text-xs">
                    <Upload className="w-4 h-4" />
                    <span>Upload Logo or Reference PNG</span>
                    <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                  </label>
                )}
              </div>

              {/* Gated Safety Notice Banner */}
              {isVipGated && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300 flex items-start gap-2 leading-relaxed">
                  <ShieldAlert className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Preview Mode:</span> Gemini Image generation is currently gated (`ENABLE_AI_IMAGE_GENERATION=false`) to prevent unexpected Google billing.
                  </div>
                </div>
              )}

              {vipError && !isVipGated && (
                <div className="p-2.5 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span className="truncate">{vipError}</span>
                </div>
              )}

              {/* Generate Button */}
              <button
                type="button"
                onClick={handleGenerateVipPost}
                disabled={isGeneratingVip || !vipPrompt.trim()}
                className="w-full py-2.5 rounded-xl font-bold text-xs bg-gradient-to-r from-amber-500 via-orange-600 to-orange-700 hover:from-amber-400 hover:to-orange-600 text-white shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isGeneratingVip ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating VIP Marketing Poster...</span>
                  </>
                ) : (
                  <>
                    <Crown className="w-4 h-4 text-amber-200" />
                    <span>Generate VIP Poster ({vipQualityTier === 'pro' ? '6' : '3'} Credits)</span>
                  </>
                )}
              </button>

              {/* Generated Result Container */}
              {vipResult && (
                <div className="pt-2 space-y-3 border-t border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-300">Generated Poster Result</span>
                    <span className="text-[10px] px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full font-bold">
                      {vipResult.aspectRatio || vipAspectRatio} • {vipQualityTier === 'pro' ? 'Pro' : 'Flash'}
                    </span>
                  </div>

                  {/* Poster Preview */}
                  <div className="relative rounded-xl overflow-hidden border border-slate-700 shadow-2xl bg-slate-950 flex items-center justify-center">
                    <img
                      src={vipResult.imageUrl}
                      alt="Generated VIP Poster"
                      className="w-full h-auto object-contain max-h-72"
                    />
                  </div>

                  {/* Action Toolbar */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadVipPng}
                      className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-orange-400" />
                      <span>Download PNG</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSaveToMedia}
                      className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{saveMediaToast ? 'Saved!' : 'Save to Media'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCreatePost}
                      className="py-2 px-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5 col-span-2"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>1-Click Create Social Post</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleInsertToCanvas}
                      className="py-1.5 px-2 rounded-xl border border-slate-800 hover:border-slate-700 text-slate-400 hover:text-slate-200 text-[11px] font-semibold transition-colors flex items-center justify-center gap-1 col-span-2"
                    >
                      <PlusCircle className="w-3 h-3 text-slate-400" />
                      <span>Insert as editable layer on canvas</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 1: PROMPT TO DESIGN (FABRIC.JS CANVAS) */}
      {/* ========================================== */}
      {activeSubTab === 'design' && (
        <div className="space-y-4">
          {/* Prompt Input */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Describe Your Vision
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Create a premium Instagram promotional post for a digital marketing agency with a black and gold theme."
              className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-orange-500/60 leading-relaxed resize-none"
            />
          </div>

          {/* Prompt Inspirations */}
          <div className="space-y-1">
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Quick Prompts:</span>
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pr-1">
              {promptInspirations.map((text, idx) => (
                <button
                  key={idx}
                  onClick={() => setPrompt(text)}
                  className="text-[10px] px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors truncate max-w-full text-left"
                >
                  {text}
                </button>
              ))}
            </div>
          </div>

          {/* Platform & Visual Style Controls */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Platform</label>
              <select
                value={selectedPlatform}
                onChange={(e) => setSelectedPlatform(e.target.value as CopilotPlatform)}
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-orange-500/60"
              >
                <option value="INSTAGRAM_POST">Instagram (1:1)</option>
                <option value="INSTAGRAM_STORY">Story / Reel (9:16)</option>
                <option value="FACEBOOK_POST">Facebook Post</option>
                <option value="TIKTOK_COVER">TikTok Cover</option>
                <option value="YOUTUBE_THUMBNAIL">YouTube Thumb</option>
                <option value="LINKEDIN_POST">LinkedIn Post</option>
                <option value="PINTEREST_PIN">Pinterest Pin</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Visual Style</label>
              <select
                value={selectedStyle}
                onChange={(e) => setSelectedStyle(e.target.value as CopilotStyle)}
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-orange-500/60"
              >
                <option value="BOLD">Bold & High Contrast</option>
                <option value="DARK_TECH">Dark Mode Tech</option>
                <option value="MINIMALIST">Clean Minimalist</option>
                <option value="LUXURY">Premium Luxury</option>
                <option value="EDITORIAL">Editorial Journal</option>
                <option value="VIBRANT">Vibrant & Playful</option>
                <option value="CORPORATE">Corporate Business</option>
              </select>
            </div>
          </div>

          {/* Brand Kit Toggle */}
          <div className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-900/60 border border-slate-800">
            <input
              type="checkbox"
              id="brandKitToggle"
              checked={useBrandKit}
              onChange={(e) => setUseBrandKit(e.target.checked)}
              className="w-3.5 h-3.5 accent-orange-500 rounded cursor-pointer"
            />
            <label htmlFor="brandKitToggle" className="text-xs text-slate-300 font-medium cursor-pointer">
              Apply Brand Identity
              <span className="block text-[10px] text-slate-400 font-normal">
                Embed {brandKit?.name || 'Default Brand'} colors & typography in Gemini generation
              </span>
            </label>
          </div>

          {generationError && (
            <div className="p-2.5 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{generationError}</span>
            </div>
          )}

          {/* Action Button */}
          <button
            onClick={handleGenerateDesign}
            disabled={isGenerating || !prompt.trim()}
            className="w-full py-2.5 rounded-xl font-bold text-xs bg-orange-600 hover:bg-orange-500 text-white shadow-lg shadow-orange-600/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Crafting 3 Unique Concepts...</span>
              </>
            ) : (
              <>
                <Zap className="w-4 h-4" />
                <span>Generate 3 Design Concepts (1 Credit)</span>
              </>
            )}
          </button>

          {/* Slow Generation Hint */}
          {isGenerating && generationSlow && (
            <p className="text-[11px] text-amber-400/80 text-center animate-pulse flex items-center justify-center gap-1">
              <Sparkles className="w-3 h-3" />
              Gemini is creating detailed layouts. Almost ready...
            </p>
          )}

          {/* Concepts Preview List */}
          {generatedConcepts.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-300">Generated Concepts</span>
                <span className="text-[10px] text-slate-400">Click to preview & apply</span>
              </div>

              <div className="space-y-2.5">
                {generatedConcepts.map((concept, idx) => (
                  <div
                    key={concept.id || idx}
                    className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-2 hover:border-orange-500/40 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-200">{concept.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 bg-slate-800 text-slate-400 rounded">
                        Option {idx + 1}
                      </span>
                    </div>

                    <ConceptThumbnail
                      canvasData={concept.canvasData}
                      artboardWidth={canvasWidth}
                      artboardHeight={canvasHeight}
                    />

                    <p className="text-[11px] text-slate-400 leading-relaxed">{concept.description}</p>

                    <button
                      onClick={() => onApplyConcept(concept)}
                      className="w-full py-1.5 px-3 bg-slate-800 hover:bg-orange-600 text-slate-200 hover:text-white rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Apply Concept to Canvas</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 2: SMART TEXT TOOLS                    */}
      {/* ========================================== */}
      {activeSubTab === 'text' && (
        <div className="space-y-4">
          {!isTextSelected ? (
            <div className="p-4 text-center rounded-xl bg-slate-900/60 border border-slate-800 text-xs text-slate-400 space-y-1">
              <Type className="w-6 h-6 mx-auto text-slate-400 mb-2" />
              <p className="font-bold text-slate-300">No Text Object Selected</p>
              <p className="text-[11px]">Click any text layer on your canvas to enable AI rewrites and translations.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Selected Text:</span>
                <p className="text-xs text-slate-200 font-medium line-clamp-3 italic">
                  &ldquo;{activeObject.text}&rdquo;
                </p>
              </div>

              {textTransformError && (
                <div className="p-2 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{textTransformError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">AI Text Actions:</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { action: 'REWRITE', label: 'Rewrite Copy' },
                    { action: 'SHORTEN', label: 'Make Shorter' },
                    { action: 'EXPAND', label: 'Make Longer' },
                    { action: 'CATCHY', label: 'More Catchy' },
                    { action: 'PROFESSIONAL', label: 'Professional' },
                    { action: 'CTA', label: 'Create CTA' },
                  ].map(({ action, label }) => (
                    <button
                      key={action}
                      onClick={() => handleTransformText(action as TextTransformType)}
                      disabled={!!textActionLoading}
                      className="py-2 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-xs text-slate-200 font-medium transition-all text-left flex items-center justify-between disabled:opacity-50"
                    >
                      <span>{label}</span>
                      {textActionLoading === action ? (
                        <Loader2 className="w-3 h-3 animate-spin text-orange-400" />
                      ) : (
                        <Sparkles className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Translation */}
              <div className="space-y-1.5 pt-1">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Translate Text:</span>
                <div className="flex gap-1.5">
                  <select
                    value={targetLanguage}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-orange-500/60"
                  >
                    <option value="Spanish">Spanish</option>
                    <option value="French">French</option>
                    <option value="German">German</option>
                    <option value="Arabic">Arabic</option>
                    <option value="Portuguese">Portuguese</option>
                    <option value="Japanese">Japanese</option>
                    <option value="Urdu">Urdu</option>
                    <option value="Hindi">Hindi</option>
                  </select>
                  <button
                    onClick={() => handleTransformText('TRANSLATE')}
                    disabled={!!textActionLoading}
                    className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold transition-all flex items-center gap-1 disabled:opacity-50"
                  >
                    {textActionLoading === 'TRANSLATE' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Languages className="w-3.5 h-3.5" />
                    )}
                    <span>Translate</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 3: BACKGROUND REMOVAL                  */}
      {/* ========================================== */}
      {activeSubTab === 'bg' && (
        <div className="space-y-4">
          {!isImageSelected ? (
            <div className="p-4 text-center rounded-xl bg-slate-900/60 border border-slate-800 text-xs text-slate-400 space-y-1">
              <ImageIcon className="w-6 h-6 mx-auto text-slate-400 mb-2" />
              <p className="font-bold text-slate-300">No Image Layer Selected</p>
              <p className="text-[11px]">Select an uploaded image on your canvas to erase its background.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">Background Tolerance</span>
                  <span className="text-orange-400 font-bold">{bgTolerance}%</span>
                </div>
                <input
                  type="range"
                  min="5"
                  max="70"
                  value={bgTolerance}
                  onChange={(e) => setBgTolerance(Number(e.target.value))}
                  className="w-full accent-orange-500 cursor-pointer"
                />
                <span className="text-[10px] text-slate-400 block">
                  Higher tolerance removes wider color variations surrounding the subject.
                </span>
              </div>

              {bgError && (
                <div className="p-2 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{bgError}</span>
                </div>
              )}

              <button
                onClick={handleRemoveBackground}
                disabled={isRemovingBg}
                className="w-full py-2.5 rounded-xl font-bold text-xs bg-orange-600 hover:bg-orange-500 text-white shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isRemovingBg ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Processing Image Pixels...</span>
                  </>
                ) : (
                  <>
                    <ImageIcon className="w-4 h-4" />
                    <span>Remove Background (Zero Cost)</span>
                  </>
                )}
              </button>

              <div className="p-2.5 rounded-xl bg-slate-900/40 border border-slate-800 text-[10px] text-slate-400 space-y-1">
                <div className="flex items-center gap-1 text-slate-300 font-semibold">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  <span>Zero-Cost Edge Extraction</span>
                </div>
                <p>Processes entirely client-side without third-party API charges.</p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
