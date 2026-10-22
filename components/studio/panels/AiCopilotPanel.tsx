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
} from 'lucide-react';
import { CopilotPlatform, CopilotStyle, DesignConcept, TextTransformType } from '@/lib/ai/studio-copilot-types';
import { BrandKitDetail, SOCIAL_PRESETS } from '@/lib/studio/fabric-types';
import { BACKGROUND_REMOVAL_EVALUATION, removeBackgroundClientSide } from '@/lib/studio/background-removal';
import ConceptThumbnail from '@/components/studio/ConceptThumbnail';

interface AiCopilotPanelProps {
  activeObject: any | null;
  onApplyConcept: (concept: DesignConcept) => void;
  onUpdateText: (newText: string) => void;
  onReplaceImage: (newUrl: string) => void;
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
  brandKit,
  currentPlatform = 'INSTAGRAM_POST',
  canvasWidth = 1080,
  canvasHeight = 1080,
}: AiCopilotPanelProps) {
  // Mode selection
  const [activeSubTab, setActiveSubTab] = useState<'design' | 'text' | 'bg'>('design');

  // 1. Prompt-to-Design State
  const [prompt, setPrompt] = useState('');
  const [selectedPlatform, setSelectedPlatform] = useState<CopilotPlatform>(
    (currentPlatform as CopilotPlatform) || 'INSTAGRAM_POST'
  );
  const [selectedStyle, setSelectedStyle] = useState<CopilotStyle>('BOLD');
  const [useBrandKit, setUseBrandKit] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedConcepts, setGeneratedConcepts] = useState<DesignConcept[]>([]);
  const [generationError, setGenerationError] = useState<string | null>(null);
  /** Shows a "taking longer than expected" hint after 15 seconds */
  const [generationSlow, setGenerationSlow] = useState(false);

  // 2. Smart Text Tools State
  const [textActionLoading, setTextActionLoading] = useState<string | null>(null);
  const [targetLanguage, setTargetLanguage] = useState('Spanish');
  const [textTransformError, setTextTransformError] = useState<string | null>(null);

  // 3. Background Tool State
  const [bgTolerance, setBgTolerance] = useState<number>(35);
  const [isRemovingBg, setIsRemovingBg] = useState(false);
  const [bgError, setBgError] = useState<string | null>(null);

  const isTextSelected =
    activeObject &&
    (activeObject.type === 'textbox' || activeObject.type === 'text' || activeObject.type === 'i-text');

  const isImageSelected = activeObject && activeObject.type === 'image';

  // Quick prompt inspirations
  const promptInspirations = [
    'Black & gold luxury promotional post for a digital marketing agency',
    'Modern tech SaaS feature announcement with dark background and orange badge',
    'Clean minimalist quote card with serif editorial typography',
    'Urgent weekend flash sale offering 50% discount sitewide',
    'High-converting hiring announcement for remote senior software engineers',
  ];

  // ==========================================
  // ACTION 1: Generate 3 Concepts via Gemini
  // ==========================================
  const handleGenerateDesign = async () => {
    if (!prompt.trim()) return;

    setIsGenerating(true);
    setGenerationError(null);
    setGenerationSlow(false);

    const dims = SOCIAL_PRESETS[selectedPlatform] || { width: 1080, height: 1080 };

    // Abort the request if Cloudflare's 30s window is about to close.
    // We use 27s so there's 3s for the server to respond before gateway timeout.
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
            <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">AI Visual Copilot</h3>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-400 border border-orange-500/20 font-bold">
            Gemini 2.5
          </span>
        </div>
        <p className="text-xs text-slate-400">Generate concepts, polish copy, and remove backgrounds with AI.</p>
      </div>

      {/* Copilot Tabs */}
      <div className="flex items-center p-1 bg-slate-950 rounded-xl border border-slate-800 text-xs">
        <button
          onClick={() => setActiveSubTab('design')}
          className={`flex-1 py-1.5 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 ${
            activeSubTab === 'design'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>Design</span>
        </button>
        <button
          onClick={() => setActiveSubTab('text')}
          className={`flex-1 py-1.5 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 ${
            activeSubTab === 'text'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          <span>Smart Text</span>
        </button>
        <button
          onClick={() => setActiveSubTab('bg')}
          className={`flex-1 py-1.5 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 ${
            activeSubTab === 'bg'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>Remove BG</span>
        </button>
      </div>

      {/* ========================================== */}
      {/* TAB 1: PROMPT TO DESIGN                    */}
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
                onChange={(e) => setSelectedPlatform(e.target.value as any)}
                className="w-full px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="INSTAGRAM_POST">Instagram (1:1)</option>
                <option value="INSTAGRAM_STORY">Story / Reel (9:16)</option>
                <option value="FACEBOOK_POST">Facebook (1.91:1)</option>
                <option value="TIKTOK_COVER">TikTok Cover (9:16)</option>
                <option value="YOUTUBE_THUMBNAIL">YouTube (16:9)</option>
                <option value="LINKEDIN_POST">LinkedIn (1.91:1)</option>
                <option value="PINTEREST_PIN">Pinterest Pin (2:3)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Visual Style</label>
              <select
                value={selectedStyle}
                onChange={(e) => setSelectedStyle(e.target.value as any)}
                className="w-full px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="BOLD">Bold & High Contrast</option>
                <option value="LUXURY">Black & Gold Luxury</option>
                <option value="DARK_TECH">Dark Modern Tech</option>
                <option value="MINIMALIST">Minimalist Clean</option>
                <option value="VIBRANT">Vibrant & Playful</option>
                <option value="CORPORATE">Corporate Executive</option>
                <option value="EDITORIAL">Serif Editorial</option>
              </select>
            </div>
          </div>

          {/* Brand Kit Toggle */}
          {brandKit && (
            <label className="flex items-center gap-2 p-2.5 bg-slate-900/60 border border-slate-800 rounded-xl cursor-pointer hover:border-slate-700 transition-colors">
              <input
                type="checkbox"
                checked={useBrandKit}
                onChange={(e) => setUseBrandKit(e.target.checked)}
                className="w-4 h-4 rounded accent-orange-500 cursor-pointer"
              />
              <div className="min-w-0 text-xs">
                <span className="font-bold text-slate-200 block">Apply Brand Identity</span>
                <span className="text-[10px] text-slate-400">
                  Embed {brandKit.name} colors & typography in Gemini generation
                </span>
              </div>
            </label>
          )}

          {/* Generate Button */}
          <button
            onClick={handleGenerateDesign}
            disabled={isGenerating || !prompt.trim()}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 active:from-orange-700 active:to-amber-700 text-white font-extrabold text-xs shadow-lg shadow-orange-950/40 transition-all disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-amber-200" />
                <span>{generationSlow ? 'Still working — Gemini is thinking...' : 'Designing 3 Concepts with Gemini...'}</span>
              </>
            ) : (
              <>
                <Zap className="w-4 h-4 text-amber-200" />
                <span>Generate 3 Design Concepts (1 Credit)</span>
              </>
            )}
          </button>

          {generationSlow && isGenerating && (
            <div className="p-2.5 bg-amber-950/30 border border-amber-500/30 rounded-xl text-xs text-amber-300 flex items-start gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0 mt-0.5" />
              <span>Taking longer than expected. Gemini is generating complex layouts — please wait up to 27 seconds…</span>
            </div>
          )}

          {generationError && (
            <div className="p-3 bg-red-950/40 border border-red-500/40 rounded-xl text-xs text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
              <span>{generationError}</span>
            </div>
          )}

          {/* Concepts Result List */}
          {generatedConcepts.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Generated Concepts ({generatedConcepts.length})
                </span>
                <button
                  onClick={handleGenerateDesign}
                  disabled={isGenerating}
                  className="text-[10px] text-orange-400 hover:text-orange-300 font-bold flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Regenerate
                </button>
              </div>

              <div className="space-y-2">
                {generatedConcepts.map((concept, index) => (
                  <div
                    key={concept.id || index}
                    className="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-orange-500/60 transition-all space-y-2.5 group"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div
                          className="w-3.5 h-3.5 rounded-full border border-slate-700 flex-shrink-0"
                          style={{ backgroundColor: concept.canvasData.background || '#0F172A' }}
                        />
                        <h4 className="text-xs font-bold text-slate-200">{concept.name}</h4>
                      </div>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono font-bold">
                        OPT {index + 1}
                      </span>
                    </div>

                    {/* Interactive Visual Thumbnail Preview */}
                    <div className="rounded-lg overflow-hidden border border-slate-800/80 bg-slate-950">
                      <ConceptThumbnail
                        canvasData={concept.canvasData}
                        artboardWidth={canvasWidth}
                        artboardHeight={canvasHeight}
                        className="w-full aspect-[4/3]"
                      />
                    </div>

                    <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                      {concept.description}
                    </p>

                    <button
                      onClick={() => onApplyConcept(concept)}
                      className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-orange-600/15 border border-orange-500/30 hover:bg-orange-600 hover:text-white text-orange-400 text-xs font-bold transition-all shadow-sm"
                    >
                      <span>Apply Concept to Canvas</span>
                      <Check className="w-3.5 h-3.5" />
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
            <div className="p-8 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/40 space-y-2">
              <Type className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-xs font-bold text-slate-300">No Text Selected</p>
              <p className="text-[11px] text-slate-400">
                Click any headline, subtitle, or body layer on the canvas to activate AI text enhancements.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Active Text Layer:
                </span>
                <p className="text-xs text-slate-200 italic line-clamp-3 font-serif">
                  “{activeObject.text}”
                </p>
              </div>

              {textTransformError && (
                <div className="p-2.5 bg-red-950/40 border border-red-500/40 rounded-xl text-xs text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                  <span>{textTransformError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Enhancement Actions
                </label>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'REWRITE', label: 'Rewrite Hook', desc: 'Fresh perspective' },
                    { id: 'CATCHY', label: 'Make Catchy', desc: 'Viral curiosity' },
                    { id: 'PROFESSIONAL', label: 'Professional', desc: 'Executive B2B' },
                    { id: 'SHORTEN', label: 'Shorten', desc: 'Punchy mobile' },
                    { id: 'EXPAND', label: 'Expand', desc: 'Add context' },
                    { id: 'CTA', label: 'Create CTA', desc: 'Action button' },
                  ].map((btn) => (
                    <button
                      key={btn.id}
                      onClick={() => handleTransformText(btn.id as any)}
                      disabled={!!textActionLoading}
                      className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-orange-500/60 hover:bg-slate-800 transition-all text-left group disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-200 group-hover:text-white">
                          {btn.label}
                        </span>
                        {textActionLoading === btn.id && (
                          <Loader2 className="w-3 h-3 animate-spin text-orange-400" />
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 block mt-0.5">{btn.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Translation */}
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Translate Copy
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={targetLanguage}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                    className="flex-1 px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-orange-500"
                  >
                    <option value="Spanish">Spanish (Español)</option>
                    <option value="French">French (Français)</option>
                    <option value="German">German (Deutsch)</option>
                    <option value="Arabic">Arabic (العربية)</option>
                    <option value="Urdu">Urdu (اردو)</option>
                    <option value="Portuguese">Portuguese</option>
                    <option value="Hindi">Hindi (हिन्दी)</option>
                  </select>
                  <button
                    onClick={() => handleTransformText('TRANSLATE')}
                    disabled={!!textActionLoading}
                    className="px-3 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-50"
                  >
                    {textActionLoading === 'TRANSLATE' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <>
                        <Languages className="w-3.5 h-3.5" />
                        <span>Translate</span>
                      </>
                    )}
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
            <div className="p-8 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/40 space-y-2">
              <ImageIcon className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-xs font-bold text-slate-300">No Image Selected</p>
              <p className="text-[11px] text-slate-400">
                Select an image layer on the canvas to isolate the subject and remove the background.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-bold uppercase tracking-wider">Tolerance Threshold</span>
                  <span className="font-mono text-slate-200 font-bold">{bgTolerance}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={80}
                  step={5}
                  value={bgTolerance}
                  onChange={(e) => setBgTolerance(parseInt(e.target.value))}
                  className="w-full accent-orange-500 cursor-pointer"
                />
                <p className="text-[10px] text-slate-400 leading-relaxed">
                  Higher tolerance removes wider backdrop color variations.
                </p>
              </div>

              <button
                onClick={handleRemoveBackground}
                disabled={isRemovingBg}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-bold text-xs shadow-lg shadow-orange-950/40 transition-all disabled:opacity-60"
              >
                {isRemovingBg ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Extracting Alpha Transparency...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>Remove Image Background (Free)</span>
                  </>
                )}
              </button>

              {bgError && (
                <div className="p-2.5 bg-red-950/40 border border-red-500/40 rounded-xl text-xs text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                  <span>{bgError}</span>
                </div>
              )}
            </div>
          )}

          {/* Model Evaluation Summary */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Background Removal Engine Evaluation
            </span>
            <div className="space-y-1.5">
              {BACKGROUND_REMOVAL_EVALUATION.map((item, idx) => (
                <div
                  key={idx}
                  className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-[10px] space-y-1"
                >
                  <div className="flex items-center justify-between font-bold text-slate-200">
                    <span>{item.method}</span>
                    <span className={item.cost.includes('Free') ? 'text-green-400' : 'text-amber-400'}>
                      {item.cost}
                    </span>
                  </div>
                  <div className="text-slate-400">
                    Performance: <span className="text-slate-300">{item.performance}</span> • Model Size: <span className="text-slate-300">{item.modelSize}</span>
                  </div>
                  <div className="text-slate-400 italic">{item.limitations}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
