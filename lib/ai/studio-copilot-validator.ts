import { DesignConcept } from './studio-copilot-types';
import { sanitizeHexColor } from '@/lib/studio/canvas-utils';

export function parseAndValidateDesignConcepts(
  rawOutput: string,
  width: number = 1080,
  height: number = 1080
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
    const background = sanitizeHexColor(rawCanvas.background, index === 0 ? '#0F172A' : index === 1 ? '#FFFFFF' : '#18181B');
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
      if (obj.name === 'background-canvas' || (obj.left === 0 && obj.top === 0 && obj.width === width && obj.height === height)) {
        continue; // Handled above
      }

      const type = obj.type === 'textbox' || obj.type === 'text' || obj.type === 'rect' || obj.type === 'circle' || obj.type === 'line'
        ? obj.type
        : 'textbox';

      const left = Number.isFinite(Number(obj.left)) ? Math.max(0, Math.min(width - 40, Number(obj.left))) : 60;
      const top = Number.isFinite(Number(obj.top)) ? Math.max(0, Math.min(height - 40, Number(obj.top))) : 60;

      if (type === 'textbox') {
        sanitizedObjects.push({
          type: 'textbox',
          left,
          top,
          width: Number.isFinite(Number(obj.width)) ? Math.min(width - left, Math.max(100, Number(obj.width))) : width - 120,
          text: typeof obj.text === 'string' ? obj.text : 'Headline Here',
          fontSize: Number.isFinite(Number(obj.fontSize)) ? Math.min(120, Math.max(14, Number(obj.fontSize))) : 36,
          fontWeight: obj.fontWeight || '700',
          fontFamily: obj.fontFamily || 'Inter',
          fill: sanitizeHexColor(obj.fill, '#FFFFFF'),
          textAlign: ['left', 'center', 'right', 'justify'].includes(obj.textAlign) ? obj.textAlign : 'left',
          lineHeight: Number.isFinite(Number(obj.lineHeight)) ? Math.min(2.5, Math.max(0.8, Number(obj.lineHeight))) : 1.2,
          charSpacing: Number.isFinite(Number(obj.charSpacing)) ? Number(obj.charSpacing) : 0,
          role: obj.role || 'body',
          styles: Array.isArray(obj.styles) ? obj.styles : [],
        });
      } else if (type === 'rect') {
        sanitizedObjects.push({
          type: 'rect',
          left,
          top,
          width: Number.isFinite(Number(obj.width)) ? Math.min(width, Math.max(20, Number(obj.width))) : 200,
          height: Number.isFinite(Number(obj.height)) ? Math.min(height, Math.max(10, Number(obj.height))) : 50,
          rx: Number.isFinite(Number(obj.rx)) ? Number(obj.rx) : 0,
          ry: Number.isFinite(Number(obj.ry)) ? Number(obj.ry) : 0,
          fill: sanitizeHexColor(obj.fill, '#F16A21'),
          stroke: obj.stroke ? sanitizeHexColor(obj.stroke, 'transparent') : undefined,
          strokeWidth: Number.isFinite(Number(obj.strokeWidth)) ? Number(obj.strokeWidth) : 0,
          opacity: Number.isFinite(Number(obj.opacity)) ? Math.min(1, Math.max(0, Number(obj.opacity))) : 1,
          role: obj.role || 'shape',
          name: obj.name || (obj.role === 'badge' ? 'cta-badge' : undefined),
        });
      } else if (type === 'circle') {
        sanitizedObjects.push({
          type: 'circle',
          left,
          top,
          radius: Number.isFinite(Number(obj.radius)) ? Math.min(width / 2, Math.max(10, Number(obj.radius))) : 50,
          fill: sanitizeHexColor(obj.fill, '#FFCE38'),
          opacity: Number.isFinite(Number(obj.opacity)) ? Math.min(1, Math.max(0, Number(obj.opacity))) : 1,
        });
      }
    }

    // Ensure there is at least one text layer
    if (!sanitizedObjects.some((o) => o.type === 'textbox')) {
      sanitizedObjects.push({
        type: 'textbox',
        left: 80,
        top: 140,
        width: width - 160,
        text: 'Transform Your Business with PostNexa',
        fontSize: 54,
        fontWeight: '800',
        fontFamily: 'Inter',
        fill: '#FFFFFF',
        role: 'heading',
        styles: [],
      });
    }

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
