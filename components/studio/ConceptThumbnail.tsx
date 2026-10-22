'use client';

import React from 'react';

interface ConceptThumbnailProps {
  canvasData: {
    background?: string;
    backgroundColor?: string;
    objects?: any[];
  };
  artboardWidth?: number;
  artboardHeight?: number;
  className?: string;
}

export default function ConceptThumbnail({
  canvasData,
  artboardWidth = 1080,
  artboardHeight = 1080,
  className = '',
}: ConceptThumbnailProps) {
  const bg = canvasData?.background || canvasData?.backgroundColor || '#0F172A';
  const objects = Array.isArray(canvasData?.objects) ? canvasData.objects : [];

  return (
    <div
      className={`relative w-full aspect-square rounded-xl overflow-hidden border border-slate-800 bg-slate-950 shadow-inner select-none ${className}`}
    >
      <svg
        viewBox={`0 0 ${artboardWidth} ${artboardHeight}`}
        className="w-full h-full block"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Artboard Base Background */}
        <rect x="0" y="0" width={artboardWidth} height={artboardHeight} fill={bg} />

        {/* Artboard Vector Elements */}
        {objects.map((obj, i) => {
          if (!obj || typeof obj !== 'object') return null;

          // Skip redundant full-artboard background rect since we render base background
          if (
            obj.name === 'background-canvas' ||
            (obj.left === 0 && obj.top === 0 && obj.width === artboardWidth && obj.height === artboardHeight)
          ) {
            return null;
          }

          if (obj.type === 'rect') {
            return (
              <rect
                key={i}
                x={obj.left || 0}
                y={obj.top || 0}
                width={obj.width || 50}
                height={obj.height || 50}
                rx={obj.rx || 0}
                ry={obj.ry || 0}
                fill={obj.fill || '#F16A21'}
                stroke={obj.stroke || 'none'}
                strokeWidth={obj.strokeWidth || 0}
                opacity={obj.opacity !== undefined ? obj.opacity : 1}
              />
            );
          }

          if (obj.type === 'circle') {
            const r = obj.radius || 30;
            return (
              <circle
                key={i}
                cx={(obj.left || 0) + r}
                cy={(obj.top || 0) + r}
                r={r}
                fill={obj.fill || '#FFCE38'}
                opacity={obj.opacity !== undefined ? obj.opacity : 1}
              />
            );
          }

          if (obj.type === 'image' && (obj.src || obj.url)) {
            return (
              <image
                key={i}
                href={obj.src || obj.url}
                x={obj.left || 0}
                y={obj.top || 0}
                width={obj.width || 200}
                height={obj.height || 200}
                preserveAspectRatio="xMidYMid slice"
                opacity={obj.opacity !== undefined ? obj.opacity : 1}
              />
            );
          }

          if (obj.type === 'textbox' || obj.type === 'text') {
            const fontSize = obj.fontSize || 32;
            const fontWeight = obj.fontWeight || '700';
            const fontFamily = obj.fontFamily || 'Inter, sans-serif';
            const fill = obj.fill || '#FFFFFF';
            const align = obj.textAlign || 'left';
            const textContent = typeof obj.text === 'string' ? obj.text : '';

            // Split into lines if text contains newlines or wrap estimate
            const lines = textContent.split('\n');

            let anchor: 'start' | 'middle' | 'end' = 'start';
            let textX = obj.left || 0;
            if (align === 'center') {
              anchor = 'middle';
              textX = (obj.left || 0) + (obj.width || 200) / 2;
            } else if (align === 'right') {
              anchor = 'end';
              textX = (obj.left || 0) + (obj.width || 200);
            }

            const lineHeight = fontSize * (obj.lineHeight || 1.18);
            const startY = (obj.top || 0) + fontSize * 0.9;

            return (
              <text
                key={i}
                x={textX}
                y={startY}
                fill={fill}
                fontSize={fontSize}
                fontWeight={fontWeight}
                fontFamily={fontFamily}
                textAnchor={anchor}
                letterSpacing={obj.charSpacing ? obj.charSpacing / 100 : undefined}
                opacity={obj.opacity !== undefined ? obj.opacity : 1}
              >
                {lines.map((line: string, lineIdx: number) => (
                  <tspan
                    key={lineIdx}
                    x={textX}
                    dy={lineIdx === 0 ? 0 : lineHeight}
                  >
                    {line}
                  </tspan>
                ))}
              </text>
            );
          }

          return null;
        })}
      </svg>
    </div>
  );
}
