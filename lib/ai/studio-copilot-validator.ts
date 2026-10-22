import { DesignConcept } from './studio-copilot-types';
import { sanitizeHexColor, resolveMediaUrl } from '@/lib/studio/canvas-utils';

/**
 * Calculates perceived brightness (YIQ formula) to ensure WCAG compliant contrast
 */
export function isColorDark(hexColor: string | undefined | null): boolean {
  if (!hexColor || typeof hexColor !== 'string') return true;
  const hex = hexColor.replace('#', '').trim();
  if (hex.length === 3) {
    const r = parseInt(hex[0] + hex[0], 16);
    const g = parseInt(hex[1] + hex[1], 16);
    const b = parseInt(hex[2] + hex[2], 16);
    return (r * 299 + g * 587 + b * 114) / 1000 < 165;
  }
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 < 165;
  }
  return true;
}

/**
 * Extracts requested CTA button copy from user prompt
 */
export function extractCtaCopyFromPrompt(prompt?: string): string {
  if (!prompt) return 'Get Started Today';
  // Exclude negative phrasing like "without button" or "no button"
  if (/\b(?:without|no)\s+button\b/i.test(prompt)) {
    return 'Get Started Today';
  }
  // Case 1: button: "Start Exploring Now" or button: Start Exploring Now
  const prefixMatch = prompt.match(/\bbutton\s*[:=]\s*["']?([A-Za-z0-9\s!→>]+?)(?:["']|[.,;\n]|$)/i);
  if (prefixMatch && prefixMatch[1] && prefixMatch[1].trim().length >= 2 && prefixMatch[1].trim().length < 35) {
    return prefixMatch[1].trim();
  }
  // Case 2: "Add a Get Started Today button" or "with a 'Get Started' button"
  const suffixMatch = prompt.match(/(?:\badd(?:\s+a)?|\bwith(?:\s+a)?)\s+["']?([A-Za-z0-9\s!→>]+?)["']?\s+button\b/i);
  if (suffixMatch && suffixMatch[1] && suffixMatch[1].trim().length >= 2 && suffixMatch[1].trim().length < 35) {
    return suffixMatch[1].trim();
  }
  // Case 3: Explicit quotes near button: e.g. "Get Started" button
  const quoteMatch = prompt.match(/["']([^"']{2,30})["']\s*button\b/i);
  if (quoteMatch && quoteMatch[1]) {
    return quoteMatch[1].trim();
  }
  return 'Get Started Today';
}

/**
 * Guarantees every CTA button container has an accompanying centered, high-contrast, editable textbox
 */
function ensureCtaIntegrity(
  objects: any[],
  width: number,
  height: number,
  userPrompt?: string
) {
  const ctaCopy = extractCtaCopyFromPrompt(userPrompt);

  // 1. Find CTA button shape: look for explicit CTA role or name first
  let ctaRectIndex = objects.findIndex(
    (o) =>
      o.type === 'rect' &&
      (o.role === 'cta' || o.name === 'cta-badge' || o.name === 'cta-button')
  );

  // Fallback: look for button-like pill rect near bottom (excluding eyebrow/metric badges)
  if (ctaRectIndex === -1) {
    ctaRectIndex = objects.findLastIndex(
      (o) =>
        o.type === 'rect' &&
        o.role !== 'badge' &&
        o.role !== 'card' &&
        !o.name?.includes('badge') &&
        !o.name?.includes('card') &&
        !o.name?.includes('canvas') &&
        (o.top || 0) >= 350 &&
        (o.rx || 0) >= 14 &&
        o.height <= 85 &&
        o.height >= 38 &&
        o.width >= 120
    );
  }

  const promptRequestsCta =
    !userPrompt ||
    /button|cta|get\s*started|sign\s*up|join|try|now|free/i.test(userPrompt);

  // If no CTA button shape was generated but the user prompt requests one, synthesize it
  if (ctaRectIndex === -1 && promptRequestsCta) {
    // Determine positioning below highest content
    const textObjects = objects.filter((o) => o.type === 'textbox');
    const lowestText = textObjects.reduce((max, o) => Math.max(max, (o.top || 0) + (o.height || 60)), 360);
    const ctaTop = Math.min(height - 120, Math.max(lowestText + 35, 480));
    const btnWidth = width >= 1000 ? Math.min(440, Math.max(380, width - 160)) : Math.min(320, width - 160);
    const btnHeight = width >= 1000 ? 78 : 60;
    const btnLeft = 80;

    const newBtn = {
      type: 'rect',
      left: btnLeft,
      top: ctaTop,
      width: btnWidth,
      height: btnHeight,
      rx: Math.round(btnHeight / 2),
      ry: Math.round(btnHeight / 2),
      fill: '#F16A21',
      role: 'cta',
      name: 'cta-badge',
    };
    objects.push(newBtn);
    ctaRectIndex = objects.length - 1;
  }

  if (ctaRectIndex !== -1) {
    const btn = objects[ctaRectIndex];
    btn.role = 'cta';
    btn.name = btn.name || 'cta-badge';

    // Upgrade CTA button dimensions for 1080x1080 social graphics
    if (width >= 1000) {
      if (btn.width < 340) {
        btn.width = Math.min(440, Math.max(380, Math.round(btn.width * 1.35)));
      }
      if (btn.height < 68) {
        btn.height = 76;
      }
    }

    // Ensure button radius looks modern (pill)
    if (!btn.rx || btn.rx < 12) {
      btn.rx = Math.min(40, Math.round(btn.height / 2));
      btn.ry = btn.rx;
    }

    // Look for matching textbox within or near the button bounds
    const matchingText = objects.find(
      (o) =>
        o.type === 'textbox' &&
        ((o.role === 'cta' || o.name === 'cta-text')
          ? (o.top >= btn.top - 60 && o.top <= btn.top + btn.height + 60)
          : (o.top >= btn.top - 15 &&
            o.top <= btn.top + btn.height + 15 &&
            o.left >= btn.left - 30 &&
            o.left <= btn.left + btn.width + 30))
    );

    const buttonFill = btn.fill || '#F16A21';
    const textFill = isColorDark(buttonFill) ? '#FFFFFF' : '#0F172A';
    const fontSize = width >= 1000
      ? Math.min(28, Math.max(24, Math.round(btn.height * 0.35)))
      : Math.min(22, Math.max(16, Math.round(btn.height * 0.36)));

    if (matchingText) {
      matchingText.role = 'cta';
      matchingText.name = 'cta-text';
      matchingText.textAlign = 'center';
      matchingText.fill = textFill;
      matchingText.fontWeight = '800';
      matchingText.fontFamily = matchingText.fontFamily || 'Inter';
      // Recenter inside button
      matchingText.left = btn.left + 10;
      matchingText.width = Math.max(80, btn.width - 20);
      matchingText.top = Math.round(btn.top + (btn.height - fontSize * 1.25) / 2);
      if (!matchingText.text || matchingText.text.trim().length === 0) {
        matchingText.text = ctaCopy;
      }
    } else {
      // Synthesize missing CTA text
      objects.push({
        type: 'textbox',
        left: btn.left + 10,
        top: Math.round(btn.top + (btn.height - fontSize * 1.25) / 2),
        width: Math.max(80, btn.width - 20),
        text: ctaCopy,
        fontSize,
        fontWeight: '800',
        fontFamily: 'Inter',
        fill: textFill,
        textAlign: 'center',
        role: 'cta',
        name: 'cta-text',
        styles: [],
      });
    }
  }
}

export function parseAndValidateDesignConcepts(
  rawOutput: string,
  width: number = 1080,
  height: number = 1080,
  userPrompt?: string
): DesignConcept[] {
  let cleaned = rawOutput.trim();

  // Strip Markdown code fences if present
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  }

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    // Attempt to locate JSON array or object if surrounded by extra text
    const jsonMatch = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]);
      } catch {
        throw new Error('Failed to parse AI design concepts JSON.');
      }
    } else {
      throw new Error('AI returned non-JSON response.');
    }
  }

  let conceptsList: any[] = [];
  if (Array.isArray(parsed)) {
    conceptsList = parsed;
  } else if (Array.isArray(parsed?.concepts)) {
    conceptsList = parsed.concepts;
  } else if (parsed?.canvasData) {
    // Single concept returned
    conceptsList = [parsed];
  } else {
    throw new Error('Malformed AI design concepts structure.');
  }

  const validConcepts: DesignConcept[] = [];

  conceptsList.forEach((c: any, index: number) => {
    const id = c.id || `concept-${index + 1}`;
    const name = typeof c.name === 'string' && c.name.trim() ? c.name.trim() : `Design Concept ${index + 1}`;
    const description = typeof c.description === 'string' && c.description.trim() ? c.description.trim() : 'AI generated layout concept.';

    const rawCanvas = c.canvasData || {};
    const defaultBg = index === 0 ? '#0F172A' : index === 1 ? '#FFFFFF' : '#0B0F19';
    const background = sanitizeHexColor(rawCanvas.background || rawCanvas.backgroundColor, defaultBg);
    const rawObjects = Array.isArray(rawCanvas.objects) ? rawCanvas.objects : [];

    const sanitizedObjects: any[] = [];

    // Ensure background-canvas exists
    sanitizedObjects.push({
      type: 'rect',
      left: 0,
      top: 0,
      width,
      height,
      fill: background,
      selectable: false,
      evented: false,
      name: 'background-canvas',
    });

    for (const obj of rawObjects) {
      if (!obj || typeof obj !== 'object') continue;
      if (
        obj.name === 'background-canvas' ||
        (obj.left === 0 && obj.top === 0 && obj.width === width && obj.height === height && obj.type === 'rect')
      ) {
        continue; // Handled above
      }

      const type =
        obj.type === 'textbox' ||
        obj.type === 'text' ||
        obj.type === 'rect' ||
        obj.type === 'circle' ||
        obj.type === 'image' ||
        obj.type === 'line'
          ? obj.type
          : 'textbox';

      // Strict bounds clamping with margin >= 40px
      const left = Number.isFinite(Number(obj.left))
        ? Math.max(40, Math.min(width - 60, Math.round(Number(obj.left))))
        : 80;
      const top = Number.isFinite(Number(obj.top))
        ? Math.max(40, Math.min(height - 60, Math.round(Number(obj.top))))
        : 80;

      if (type === 'textbox' || type === 'text') {
        const textStr = typeof obj.text === 'string' && obj.text.trim() ? obj.text.trim() : 'Design Headline';
        let fontSize = Number.isFinite(Number(obj.fontSize))
          ? Math.min(100, Math.max(14, Math.round(Number(obj.fontSize))))
          : 36;

        // Ensure primary headlines have strong mobile readability on 1080x1080 canvas
        const isHeading =
          obj.role === 'heading' ||
          obj.name === 'headline' ||
          (fontSize >= 44 && obj.role !== 'cta' && obj.role !== 'badge' && obj.name !== 'cta-text');
        if (isHeading && width >= 1000) {
          fontSize = Math.max(74, Math.min(92, fontSize));
        }

        const fontColor = sanitizeHexColor(obj.fill, isColorDark(background) ? '#FFFFFF' : '#0F172A');

        sanitizedObjects.push({
          type: 'textbox',
          left,
          top,
          width: Number.isFinite(Number(obj.width))
            ? Math.min(width - left - 40, Math.max(80, Math.round(Number(obj.width))))
            : Math.max(120, width - left - 80),
          text: textStr,
          fontSize,
          fontWeight: obj.fontWeight || (fontSize >= 40 ? '800' : '400'),
          fontFamily: obj.fontFamily || 'Inter',
          fill: fontColor,
          textAlign: ['left', 'center', 'right', 'justify'].includes(obj.textAlign) ? obj.textAlign : 'left',
          lineHeight: Number.isFinite(Number(obj.lineHeight)) ? Math.min(2.2, Math.max(0.85, Number(obj.lineHeight))) : 1.18,
          charSpacing: Number.isFinite(Number(obj.charSpacing)) ? Number(obj.charSpacing) : 0,
          role: obj.role || (fontSize >= 44 ? 'heading' : 'body'),
          name: obj.name,
          styles: Array.isArray(obj.styles) ? obj.styles : [],
        });
      } else if (type === 'rect') {
        const rectWidth = Number.isFinite(Number(obj.width))
          ? Math.min(width - left, Math.max(15, Math.round(Number(obj.width))))
          : 240;
        const rectHeight = Number.isFinite(Number(obj.height))
          ? Math.min(height - top, Math.max(8, Math.round(Number(obj.height))))
          : 56;

        sanitizedObjects.push({
          type: 'rect',
          left,
          top,
          width: rectWidth,
          height: rectHeight,
          rx: Number.isFinite(Number(obj.rx)) ? Math.round(Number(obj.rx)) : 0,
          ry: Number.isFinite(Number(obj.ry)) ? Math.round(Number(obj.ry)) : 0,
          fill: sanitizeHexColor(obj.fill, '#F16A21'),
          stroke: obj.stroke ? sanitizeHexColor(obj.stroke, 'transparent') : undefined,
          strokeWidth: Number.isFinite(Number(obj.strokeWidth)) ? Number(obj.strokeWidth) : 0,
          opacity: Number.isFinite(Number(obj.opacity)) ? Math.min(1, Math.max(0.05, Number(obj.opacity))) : 1,
          role: obj.role || 'shape',
          name: obj.name || (obj.role === 'badge' ? 'eyebrow-badge' : undefined),
        });
      } else if (type === 'circle') {
        const radius = Number.isFinite(Number(obj.radius))
          ? Math.min(width / 2, Math.max(8, Math.round(Number(obj.radius))))
          : 45;

        sanitizedObjects.push({
          type: 'circle',
          left,
          top,
          radius,
          fill: sanitizeHexColor(obj.fill, '#FFCE38'),
          opacity: Number.isFinite(Number(obj.opacity)) ? Math.min(1, Math.max(0.05, Number(obj.opacity))) : 1,
          role: obj.role || 'shape',
          name: obj.name || 'accent-circle',
        });
      } else if (type === 'image') {
        const rawSrc = obj.src || obj.url;
        const resolvedSrc = resolveMediaUrl(rawSrc);
        if (resolvedSrc) {
          const imgWidth = Number.isFinite(Number(obj.width)) ? Math.min(width - left, Math.max(50, Math.round(Number(obj.width)))) : 360;
          const imgHeight = Number.isFinite(Number(obj.height)) ? Math.min(height - top, Math.max(50, Math.round(Number(obj.height)))) : 360;

          sanitizedObjects.push({
            type: 'image',
            left,
            top,
            width: imgWidth,
            height: imgHeight,
            src: resolvedSrc,
            crossOrigin: 'anonymous',
            role: obj.role || 'media',
            name: obj.name || 'product-image',
          });
        }
      }
    }

    // Ensure there is at least one headline text layer
    if (!sanitizedObjects.some((o) => o.type === 'textbox' && o.role === 'heading')) {
      sanitizedObjects.push({
        type: 'textbox',
        left: 80,
        top: 140,
        width: width - 160,
        text: 'Grow Your Brand with PostNexa',
        fontSize: width >= 1000 ? 78 : 54,
        fontWeight: '800',
        fontFamily: 'Inter',
        fill: isColorDark(background) ? '#FFFFFF' : '#0F172A',
        role: 'heading',
        name: 'headline',
        styles: [],
      });
    }

    // Enforce CTA Button & Text Integrity
    ensureCtaIntegrity(sanitizedObjects, width, height, userPrompt);

    validConcepts.push({
      id,
      name,
      description,
      canvasData: {
        version: '5.3.0',
        background,
        backgroundColor: background,
        objects: sanitizedObjects,
      },
    });
  });

  if (validConcepts.length === 0) {
    throw new Error('No valid design concepts could be extracted from AI output.');
  }

  return validConcepts;
}

export function parseAndValidateTextTransform(rawOutput: string, originalText: string): string {
  let cleaned = rawOutput.trim();

  // Strip Markdown code fences if present
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  }

  try {
    const parsed = JSON.parse(cleaned);
    if (typeof parsed === 'string' && parsed.trim().length > 0) {
      return parsed.trim();
    }
    if (typeof parsed?.transformedText === 'string' && parsed.transformedText.trim().length > 0) {
      return parsed.transformedText.trim();
    }
  } catch {
    // If not JSON, check if it's plain text without braces
    if (!cleaned.startsWith('{') && cleaned.length > 0 && cleaned.length < 1000) {
      return cleaned.replace(/^["']|["']$/g, '').trim();
    }
  }

  return originalText;
}
