'use client';

import React from 'react';
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Copy,
  Trash2,
  Maximize,
  Sliders,
  Type,
  Square,
  Layers,
  Palette,
  Layout,
  Sparkles,
} from 'lucide-react';
import { AVAILABLE_FONTS, SOCIAL_PRESETS, BrandKitDetail } from '@/lib/studio/fabric-types';

interface PropertiesPanelProps {
  activeObject: any | null;
  canvasWidth: number;
  canvasHeight: number;
  canvasBg: string;
  onUpdateProps: (props: Record<string, any>) => void;
  onAlign: (alignment: 'centerH' | 'centerV' | 'left' | 'right' | 'top' | 'bottom') => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onChangeCanvasBg: (color: string) => void;
  onSelectPresetDimensions: (presetKey: string) => void;
  brandKit?: BrandKitDetail | null;
}

export default function PropertiesPanel({
  activeObject,
  canvasWidth,
  canvasHeight,
  canvasBg,
  onUpdateProps,
  onAlign,
  onDelete,
  onDuplicate,
  onChangeCanvasBg,
  onSelectPresetDimensions,
  brandKit,
}: PropertiesPanelProps) {
  // Brand color shortcuts
  const brandColors = brandKit
    ? [brandKit.primaryColor, brandKit.secondaryColor, brandKit.accentColor, brandKit.backgroundColor, '#FFFFFF', '#000000']
    : ['#F16A21', '#1E293B', '#FFCE38', '#FFFFFF', '#000000'];

  // If nothing is selected, display Canvas Settings & Preset Resizer
  if (!activeObject) {
    return (
      <div className="p-4 space-y-6 select-none">
        <div>
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Canvas Artboard</h3>
          <p className="text-xs text-slate-400">Configure canvas dimensions and background color.</p>
        </div>

        {/* Current Dimensions */}
        <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>Dimensions:</span>
            <span className="font-mono font-bold text-orange-400">
              {canvasWidth} × {canvasHeight} px
            </span>
          </div>
        </div>

        {/* Background Color Picker */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300">Background Color</label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={canvasBg.startsWith('#') ? canvasBg : '#FFFFFF'}
              onChange={(e) => onChangeCanvasBg(e.target.value)}
              className="w-9 h-9 rounded-lg border border-slate-700 bg-transparent cursor-pointer"
            />
            <input
              type="text"
              value={canvasBg}
              onChange={(e) => onChangeCanvasBg(e.target.value)}
              className="w-28 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs font-mono text-slate-200"
            />
          </div>

          {/* Quick Brand Colors */}
          <div className="flex items-center gap-2 pt-1">
            {brandColors.map((c, i) => (
              <button
                key={i}
                onClick={() => onChangeCanvasBg(c)}
                className="w-6 h-6 rounded-full border border-slate-700 hover:scale-110 transition-transform"
                style={{ backgroundColor: c }}
                title={c}
              />
            ))}
          </div>
        </div>

        {/* Social Format Presets */}
        <div className="space-y-2 pt-2 border-t border-slate-800">
          <label className="text-xs font-bold text-slate-300">Social Format Presets</label>
          <div className="grid grid-cols-1 gap-1.5 max-h-[300px] overflow-y-auto pr-1">
            {Object.entries(SOCIAL_PRESETS).map(([key, preset]) => (
              <button
                key={key}
                onClick={() => onSelectPresetDimensions(key)}
                className="w-full flex items-center justify-between p-2 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-orange-500/60 hover:bg-slate-800 transition-all text-left text-xs"
              >
                <span className="text-slate-200 font-medium">{preset.label}</span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {preset.width}×{preset.height}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const isText = activeObject.type === 'textbox' || activeObject.type === 'text' || activeObject.type === 'i-text';
  const isShape = activeObject.type === 'rect' || activeObject.type === 'circle' || activeObject.type === 'triangle' || activeObject.type === 'polygon' || activeObject.type === 'line';

  return (
    <div className="p-4 space-y-5 select-none">
      {/* Header & Quick Actions */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
        <div>
          <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
            {isText ? 'Text Inspector' : isShape ? 'Shape Properties' : 'Element Settings'}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono">
            {activeObject.type} • {Math.round(activeObject.left || 0)}, {Math.round(activeObject.top || 0)}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={onDuplicate}
            title="Duplicate"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            onClick={onDelete}
            title="Delete"
            className="p-1.5 rounded hover:bg-red-500/10 text-slate-400 hover:text-red-400 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick AI Smart Rewrite Banner for Text */}
      {isText && (
        <div className="p-2.5 rounded-xl bg-orange-500/10 border border-orange-500/30 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-orange-400" />
            <span className="text-xs font-bold text-orange-300">AI Smart Text Active</span>
          </div>
          <span className="text-[10px] text-orange-400 font-bold">Use AI Tab ➔</span>
        </div>
      )}

      {/* Alignment Tools */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Alignment</label>
        <div className="grid grid-cols-4 gap-1">
          <button
            onClick={() => onAlign('centerH')}
            className="p-1.5 rounded bg-slate-900 border border-slate-800 hover:bg-slate-800 text-xs text-slate-300 font-medium"
            title="Center Horizontally"
          >
            Center H
          </button>
          <button
            onClick={() => onAlign('centerV')}
            className="p-1.5 rounded bg-slate-900 border border-slate-800 hover:bg-slate-800 text-xs text-slate-300 font-medium"
            title="Center Vertically"
          >
            Center V
          </button>
          <button
            onClick={() => onAlign('left')}
            className="p-1.5 rounded bg-slate-900 border border-slate-800 hover:bg-slate-800 text-xs text-slate-300 font-medium"
            title="Align Left"
          >
            Left
          </button>
          <button
            onClick={() => onAlign('right')}
            className="p-1.5 rounded bg-slate-900 border border-slate-800 hover:bg-slate-800 text-xs text-slate-300 font-medium"
            title="Align Right"
          >
            Right
          </button>
        </div>
      </div>

      {/* TEXT SPECIFIC CONTROLS */}
      {isText && (
        <div className="space-y-4">
          {/* Font Family */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Font Family</label>
            <select
              value={activeObject.fontFamily || 'Inter'}
              onChange={(e) => onUpdateProps({ fontFamily: e.target.value })}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-orange-500"
            >
              {AVAILABLE_FONTS.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name} ({f.category})
                </option>
              ))}
            </select>
          </div>

          {/* Font Size & Weight */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Size (px)</label>
              <input
                type="number"
                min={10}
                max={200}
                value={activeObject.fontSize || 32}
                onChange={(e) => onUpdateProps({ fontSize: parseInt(e.target.value) || 32 })}
                className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Weight</label>
              <select
                value={activeObject.fontWeight || 'normal'}
                onChange={(e) => onUpdateProps({ fontWeight: e.target.value })}
                className="w-full px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200"
              >
                <option value="400">Regular (400)</option>
                <option value="500">Medium (500)</option>
                <option value="600">Semibold (600)</option>
                <option value="700">Bold (700)</option>
                <option value="800">Extrabold (800)</option>
                <option value="900">Black (900)</option>
              </select>
            </div>
          </div>

          {/* Text Style & Alignment Toggles */}
          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
            <button
              onClick={() => onUpdateProps({ fontWeight: activeObject.fontWeight === 'bold' || activeObject.fontWeight === '700' ? '400' : '700' })}
              className={`p-1.5 rounded flex-1 flex justify-center ${
                activeObject.fontWeight === 'bold' || activeObject.fontWeight === '700' ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onUpdateProps({ fontStyle: activeObject.fontStyle === 'italic' ? 'normal' : 'italic' })}
              className={`p-1.5 rounded flex-1 flex justify-center ${
                activeObject.fontStyle === 'italic' ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onUpdateProps({ underline: !activeObject.underline })}
              className={`p-1.5 rounded flex-1 flex justify-center ${
                activeObject.underline ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <div className="w-[1px] h-4 bg-slate-800" />
            <button
              onClick={() => onUpdateProps({ textAlign: 'left' })}
              className={`p-1.5 rounded flex-1 flex justify-center ${
                activeObject.textAlign === 'left' ? 'bg-slate-800 text-orange-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onUpdateProps({ textAlign: 'center' })}
              className={`p-1.5 rounded flex-1 flex justify-center ${
                activeObject.textAlign === 'center' ? 'bg-slate-800 text-orange-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onUpdateProps({ textAlign: 'right' })}
              className={`p-1.5 rounded flex-1 flex justify-center ${
                activeObject.textAlign === 'right' ? 'bg-slate-800 text-orange-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <AlignRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Text Color */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Text Color</label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={typeof activeObject.fill === 'string' && activeObject.fill.startsWith('#') ? activeObject.fill : '#FFFFFF'}
                onChange={(e) => onUpdateProps({ fill: e.target.value })}
                className="w-8 h-8 rounded border border-slate-700 bg-transparent cursor-pointer"
              />
              <input
                type="text"
                value={typeof activeObject.fill === 'string' ? activeObject.fill : '#FFFFFF'}
                onChange={(e) => onUpdateProps({ fill: e.target.value })}
                className="w-28 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs font-mono text-slate-200"
              />
            </div>
            {/* Brand Colors */}
            <div className="flex items-center gap-2 pt-1">
              {brandColors.map((c, i) => (
                <button
                  key={i}
                  onClick={() => onUpdateProps({ fill: c })}
                  className="w-5 h-5 rounded-full border border-slate-700 hover:scale-110 transition-transform"
                  style={{ backgroundColor: c }}
                  title={c}
                />
              ))}
            </div>
          </div>

          {/* Letter Spacing & Line Height */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Spacing</label>
              <input
                type="number"
                min={-50}
                max={500}
                step={20}
                value={activeObject.charSpacing || 0}
                onChange={(e) => onUpdateProps({ charSpacing: parseInt(e.target.value) || 0 })}
                className="w-full px-3 py-1 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Line Height</label>
              <input
                type="number"
                min={0.8}
                max={3.0}
                step={0.1}
                value={activeObject.lineHeight || 1.2}
                onChange={(e) => onUpdateProps({ lineHeight: parseFloat(e.target.value) || 1.2 })}
                className="w-full px-3 py-1 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
              />
            </div>
          </div>
        </div>
      )}

      {/* SHAPE SPECIFIC CONTROLS */}
      {isShape && (
        <div className="space-y-4">
          {/* Fill Color */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Fill Color</label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={typeof activeObject.fill === 'string' && activeObject.fill.startsWith('#') ? activeObject.fill : '#F16A21'}
                onChange={(e) => onUpdateProps({ fill: e.target.value })}
                className="w-8 h-8 rounded border border-slate-700 bg-transparent cursor-pointer"
              />
              <input
                type="text"
                value={typeof activeObject.fill === 'string' ? activeObject.fill : '#F16A21'}
                onChange={(e) => onUpdateProps({ fill: e.target.value })}
                className="w-28 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs font-mono text-slate-200"
              />
            </div>
            {/* Brand Colors */}
            <div className="flex items-center gap-2 pt-1">
              {brandColors.map((c, i) => (
                <button
                  key={i}
                  onClick={() => onUpdateProps({ fill: c })}
                  className="w-5 h-5 rounded-full border border-slate-700 hover:scale-110 transition-transform"
                  style={{ backgroundColor: c }}
                  title={c}
                />
              ))}
            </div>
          </div>

          {/* Stroke & Stroke Width */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Border Width</label>
              <input
                type="number"
                min={0}
                max={30}
                value={activeObject.strokeWidth || 0}
                onChange={(e) => onUpdateProps({ strokeWidth: parseInt(e.target.value) || 0 })}
                className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
              />
            </div>
            {activeObject.type === 'rect' && (
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Corner Radius</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={activeObject.rx || 0}
                  onChange={(e) => {
                    const r = parseInt(e.target.value) || 0;
                    onUpdateProps({ rx: r, ry: r });
                  }}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
                />
              </div>
            )}
          </div>

          {/* Opacity Slider */}
          <div className="space-y-1.5 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-bold uppercase tracking-wider">Opacity</span>
              <span className="font-mono">{Math.round((activeObject.opacity ?? 1) * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={activeObject.opacity ?? 1}
              onChange={(e) => onUpdateProps({ opacity: parseFloat(e.target.value) })}
              className="w-full accent-orange-500"
            />
          </div>
        </div>
      )}
    </div>
  );
}
