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
