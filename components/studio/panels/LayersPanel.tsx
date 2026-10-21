'use client';

import React from 'react';
import { Layers, Eye, EyeOff, Lock, Unlock, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { LayerItem } from '@/lib/studio/fabric-types';

interface LayersPanelProps {
  layers: LayerItem[];
  onReorder: (fromIndex: number, toIndex: number) => void;
  onToggleLock: (index: number) => void;
  onToggleVisibility: (index: number) => void;
  onDeleteLayer: (index: number) => void;
}

export default function LayersPanel({
  layers,
  onReorder,
  onToggleLock,
  onToggleVisibility,
  onDeleteLayer,
}: LayersPanelProps) {
  // Fabric stacks objects 0 (bottom) to n (top).
  // In UI, we typically display top layer first, so we reverse for display:
  const displayLayers = [...layers].reverse();

  return (
    <div className="p-4 space-y-4 select-none">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Canvas Layers</h3>
          <p className="text-xs text-slate-400">Reorder z-index, lock positions, or hide elements.</p>
        </div>
        <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono font-bold">
          {layers.length}
        </span>
      </div>

      {layers.length === 0 ? (
        <div className="p-8 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/40">
          <Layers className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-xs text-slate-400">No objects on canvas.</p>
          <p className="text-[10px] text-slate-400 mt-0.5">Add text or shapes to create layers.</p>
        </div>
      ) : (
        <div className="space-y-1.5 max-h-[480px] overflow-y-auto pr-1">
          {displayLayers.map((layer) => {
            const actualIndex = layer.index;
            return (
              <div
                key={layer.id}
                className="flex items-center justify-between p-2.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 transition-all group"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  {layer.previewColor ? (
                    <div
                      className="w-4 h-4 rounded-full border border-slate-700 flex-shrink-0"
                      style={{ backgroundColor: layer.previewColor }}
                    />
                  ) : (
                    <div className="w-4 h-4 rounded bg-slate-800 flex items-center justify-center text-[9px] text-slate-400 font-mono flex-shrink-0">
                      {layer.type.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <span className="text-xs text-slate-200 font-medium truncate">{layer.name}</span>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0">
                  {/* Move Up */}
                  <button
                    onClick={() => onReorder(actualIndex, Math.min(layers.length - 1, actualIndex + 1))}
                    disabled={actualIndex >= layers.length - 1}
                    title="Bring Forward"
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 disabled:opacity-30 disabled:pointer-events-none"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>

                  {/* Move Down */}
                  <button
                    onClick={() => onReorder(actualIndex, Math.max(0, actualIndex - 1))}
                    disabled={actualIndex <= 0}
                    title="Send Backward"
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 disabled:opacity-30 disabled:pointer-events-none"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>

                  {/* Lock Toggle */}
                  <button
                    onClick={() => onToggleLock(actualIndex)}
                    title={layer.locked ? 'Unlock Layer' : 'Lock Layer'}
                    className={`p-1 rounded hover:bg-slate-800 transition-colors ${
                      layer.locked ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>

                  {/* Visibility Toggle */}
                  <button
                    onClick={() => onToggleVisibility(actualIndex)}
                    title={layer.visible ? 'Hide Layer' : 'Show Layer'}
                    className={`p-1 rounded hover:bg-slate-800 transition-colors ${
                      layer.visible ? 'text-slate-400 hover:text-slate-200' : 'text-red-400'
                    }`}
                  >
                    {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>

                  {/* Delete */}
                  <button
                    onClick={() => onDeleteLayer(actualIndex)}
                    title="Delete Layer"
                    className="p-1 rounded hover:bg-red-500/10 text-slate-400 hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
