/**
 * PostNexa AI Content Studio — Canvas Utilities & Export Engine
 */

export function sanitizeHexColor(color: string | undefined | null, fallback: string = '#000000'): string {
  if (!color || typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  if (/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return fallback;
}

export function sanitizeCanvasDimensions(width: any, height: any): { width: number; height: number } {
  const w = Number.isInteger(Number(width)) && Number(width) >= 100 && Number(width) <= 4000
    ? Number(width)
    : 1080;
  const h = Number.isInteger(Number(height)) && Number(height) >= 100 && Number(height) <= 4000
    ? Number(height)
    : 1080;
  return { width: w, height: h };
}

export function buildExportFilename(title?: string, format: string = 'png'): string {
  const cleanTitle = (title || 'postnexa-design')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 50);
  const ext = format === 'jpeg' ? 'jpg' : format;
  return `${cleanTitle}-${Date.now()}.${ext}`;
}

export function calculateFitScale(
  canvasWidth: number,
  canvasHeight: number,
  containerWidth: number,
  containerHeight: number,
  padding: number = 60
): number {
  if (containerWidth <= 0 || containerHeight <= 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return 1;
  }
  const availW = Math.max(100, containerWidth - padding);
  const availH = Math.max(100, containerHeight - padding);
  const scaleX = availW / canvasWidth;
  const scaleY = availH / canvasHeight;
  const scale = Math.min(scaleX, scaleY, 1.0); // Never upscale by default
  return Math.max(0.1, Math.min(scale, 1.0));
}

/**
 * Converts a base64 DataURL into a standard binary Web Blob
 */
export function dataURLtoBlob(dataUrl: string): Blob {
  const arr = dataUrl.split(',');
  const mimeMatch = arr[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

/**
 * Safely resolves any relative R2 key, media URL, or proxy URL to a valid streaming HTTPS/proxy path
 */
export function resolveMediaUrl(urlOrKey: string | null | undefined): string {
  if (!urlOrKey) return '';
  const trimmed = urlOrKey.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('/api/media/')) {
    return trimmed;
  }
  const cleanKey = trimmed.replace(/^\/+/, '');
  const encodedPath = cleanKey
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return `/api/media/${encodedPath}`;
}

/**
 * Format bytes to readable string (e.g. 1.2 MB)
 */
export function formatBytes(bytes: number, decimals: number = 1): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/**
 * Pure JSON-level smart resizing that scales layout objects proportionally
 * without distorting text or causing clipping across different social media aspect ratios.
 */
export function smartResizeCanvasJSON(
  canvasData: any,
  fromWidth: number,
  fromHeight: number,
  toWidth: number,
  toHeight: number
): any {
  if (!canvasData || typeof canvasData !== 'object') return canvasData;
  if (!fromWidth || !fromHeight || !toWidth || !toHeight) return canvasData;
  if (fromWidth === toWidth && fromHeight === toHeight) return canvasData;

  const scaleX = toWidth / fromWidth;
  const scaleY = toHeight / fromHeight;
  const uniformScale = Math.min(scaleX, scaleY);

  const cloned = JSON.parse(JSON.stringify(canvasData));
  const objects = Array.isArray(cloned.objects) ? cloned.objects : [];

  cloned.objects = objects.map((obj: any, index: number) => {
    if (!obj || typeof obj !== 'object') return obj;

    const isBackground =
      obj.id === 'background-canvas' ||
      obj.role === 'background' ||
      (index === 0 &&
        obj.type === 'rect' &&
        (obj.left === 0 || obj.left === undefined) &&
        (obj.top === 0 || obj.top === undefined) &&
        Math.abs((obj.width || 0) * (obj.scaleX || 1) - fromWidth) < 10 &&
        Math.abs((obj.height || 0) * (obj.scaleY || 1) - fromHeight) < 10);

    if (isBackground) {
      return {
        ...obj,
        left: 0,
        top: 0,
        width: toWidth,
        height: toHeight,
        scaleX: 1,
        scaleY: 1,
      };
    }

    const currentLeft = typeof obj.left === 'number' ? obj.left : 0;
    const currentTop = typeof obj.top === 'number' ? obj.top : 0;
    const newLeft = Math.round(currentLeft * scaleX);
    const newTop = Math.round(currentTop * scaleY);

    if (obj.type === 'textbox' || obj.type === 'text') {
      const origFontSize = typeof obj.fontSize === 'number' ? obj.fontSize : 24;
      const origWidth = typeof obj.width === 'number' ? obj.width : 200;
      const newFontSize = Math.max(12, Math.round(origFontSize * uniformScale));
      const newWidth = Math.max(80, Math.round(origWidth * scaleX));

      return {
        ...obj,
        left: newLeft,
        top: newTop,
        fontSize: newFontSize,
        width: newWidth,
        scaleX: 1,
        scaleY: 1,
      };
    }

    if (obj.type === 'rect') {
      const origW = typeof obj.width === 'number' ? obj.width : 100;
      const origH = typeof obj.height === 'number' ? obj.height : 100;
      const newW = Math.round(origW * scaleX);
      const newH = Math.round(origH * scaleY);
      const rx = typeof obj.rx === 'number' ? Math.round(obj.rx * uniformScale) : undefined;
      const ry = typeof obj.ry === 'number' ? Math.round(obj.ry * uniformScale) : undefined;

      return {
        ...obj,
        left: newLeft,
        top: newTop,
        width: newW,
        height: newH,
        ...(rx !== undefined ? { rx, ry } : {}),
      };
    }

    if (obj.type === 'circle') {
      const origRadius = typeof obj.radius === 'number' ? obj.radius : 50;
      const newRadius = Math.round(origRadius * uniformScale);
      return {
        ...obj,
        left: newLeft,
        top: newTop,
        radius: newRadius,
      };
    }

    // Default for images, polygons, paths, groups
    const curScaleX = typeof obj.scaleX === 'number' ? obj.scaleX : 1;
    const curScaleY = typeof obj.scaleY === 'number' ? obj.scaleY : 1;

    return {
      ...obj,
      left: newLeft,
      top: newTop,
      scaleX: Number((curScaleX * uniformScale).toFixed(4)),
      scaleY: Number((curScaleY * uniformScale).toFixed(4)),
    };
  });

  return cloned;
}

/**
 * Live Fabric.js Canvas Object Resizing Engine.
 * Modifies and repositions objects on the active artboard with full coordinate sync.
 */
export function smartResizeCanvasObjects(
  canvas: any,
  fromWidth: number,
  fromHeight: number,
  toWidth: number,
  toHeight: number
): void {
  if (!canvas || !fromWidth || !fromHeight || !toWidth || !toHeight) return;
  if (fromWidth === toWidth && fromHeight === toHeight) return;

  const scaleX = toWidth / fromWidth;
  const scaleY = toHeight / fromHeight;
  const uniformScale = Math.min(scaleX, scaleY);

  if (typeof canvas.setWidth === 'function') canvas.setWidth(toWidth);
  if (typeof canvas.setHeight === 'function') canvas.setHeight(toHeight);

  const objects = typeof canvas.getObjects === 'function' ? canvas.getObjects() : [];
  objects.forEach((obj: any, index: number) => {
    const isBackground =
      obj.id === 'background-canvas' ||
      obj.role === 'background' ||
      (index === 0 &&
        obj.type === 'rect' &&
        (obj.left === 0 || obj.left === undefined) &&
        (obj.top === 0 || obj.top === undefined) &&
        Math.abs((obj.width || 0) * (obj.scaleX || 1) - fromWidth) < 10 &&
        Math.abs((obj.height || 0) * (obj.scaleY || 1) - fromHeight) < 10);

    if (isBackground) {
      obj.set({
        left: 0,
        top: 0,
        width: toWidth,
        height: toHeight,
        scaleX: 1,
        scaleY: 1,
      });
      obj.setCoords();
      return;
    }

    const currentLeft = typeof obj.left === 'number' ? obj.left : 0;
    const currentTop = typeof obj.top === 'number' ? obj.top : 0;
    const newLeft = Math.round(currentLeft * scaleX);
    const newTop = Math.round(currentTop * scaleY);

    if (obj.type === 'textbox' || obj.type === 'text') {
      const origFontSize = typeof obj.fontSize === 'number' ? obj.fontSize : 24;
      const origWidth = typeof obj.width === 'number' ? obj.width : 200;
      const newFontSize = Math.max(12, Math.round(origFontSize * uniformScale));
      const newWidth = Math.max(80, Math.round(origWidth * scaleX));

      obj.set({
        left: newLeft,
        top: newTop,
        fontSize: newFontSize,
        width: newWidth,
        scaleX: 1,
        scaleY: 1,
      });
    } else if (obj.type === 'rect') {
      const origW = typeof obj.width === 'number' ? obj.width : 100;
      const origH = typeof obj.height === 'number' ? obj.height : 100;
      const newW = Math.round(origW * scaleX);
      const newH = Math.round(origH * scaleY);

      obj.set({
        left: newLeft,
        top: newTop,
        width: newW,
        height: newH,
      });
      if (typeof obj.rx === 'number') obj.set('rx', Math.round(obj.rx * uniformScale));
      if (typeof obj.ry === 'number') obj.set('ry', Math.round(obj.ry * uniformScale));
    } else if (obj.type === 'circle') {
      const origRadius = typeof obj.radius === 'number' ? obj.radius : 50;
      obj.set({
        left: newLeft,
        top: newTop,
        radius: Math.round(origRadius * uniformScale),
      });
    } else {
      const curScaleX = typeof obj.scaleX === 'number' ? obj.scaleX : 1;
      const curScaleY = typeof obj.scaleY === 'number' ? obj.scaleY : 1;
      obj.set({
        left: newLeft,
        top: newTop,
        scaleX: Number((curScaleX * uniformScale).toFixed(4)),
        scaleY: Number((curScaleY * uniformScale).toFixed(4)),
      });
    }

    obj.setCoords();
  });

  if (typeof canvas.renderAll === 'function') canvas.renderAll();
}
