import { SampledFrame, VideoUnderstandingMetadata, DEFAULT_FRAME_SAMPLE_COUNT_FAST, DEFAULT_FRAME_SAMPLE_COUNT_DEEP, VideoAnalysisMode } from './types';

class ClientSemaphore {
  private queue: (() => void)[] = [];
  private active = 0;
  constructor(private maxConcurrency: number) {}

  async acquire(): Promise<void> {
    if (this.active < this.maxConcurrency) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.queue.push(resolve));
  }

  release(): void {
    this.active--;
    const next = this.queue.shift();
    if (next) {
      this.active++;
      next();
    }
  }
}

// Limit concurrent browser video decoders to 2 to prevent memory spikes
const extractorSemaphore = new ClientSemaphore(2);

/**
 * Calculates optimal frame extraction timestamps evenly distributed across duration
 */
export function calculateSampleTimestamps(duration: number, mode: VideoAnalysisMode = 'FAST'): number[] {
  const safeDuration = Math.max(1, duration);
  const count = mode === 'DEEP' ? DEFAULT_FRAME_SAMPLE_COUNT_DEEP : DEFAULT_FRAME_SAMPLE_COUNT_FAST;

  if (safeDuration <= 2) {
    return [safeDuration * 0.5];
  }

  if (count === 3) {
    // Sample at 15%, 50%, 85% of duration
    return [
      Math.max(0.5, safeDuration * 0.15),
      safeDuration * 0.5,
      Math.min(safeDuration - 0.5, safeDuration * 0.85),
    ];
  }

  // 5 frames: 10%, 30%, 50%, 70%, 90%
  return [
    Math.max(0.5, safeDuration * 0.1),
    safeDuration * 0.3,
    safeDuration * 0.5,
    safeDuration * 0.7,
    Math.min(safeDuration - 0.5, safeDuration * 0.9),
  ];
}

/**
 * Determines aspect ratio classification from width and height
 */
export function classifyAspectRatio(width: number, height: number): '16:9' | '9:16' | '1:1' | '4:5' | 'other' {
  if (!width || !height) return 'other';
  const ratio = width / height;

  if (Math.abs(ratio - 16 / 9) < 0.15) return '16:9';
  if (Math.abs(ratio - 9 / 16) < 0.15) return '9:16';
  if (Math.abs(ratio - 1.0) < 0.15) return '1:1';
  if (Math.abs(ratio - 4 / 5) < 0.15) return '4:5';

  return ratio < 0.8 ? '9:16' : ratio > 1.2 ? '16:9' : 'other';
}

export interface ClientExtractionResult {
  metadata: VideoUnderstandingMetadata;
  frames: SampledFrame[];
  thumbnailUrl: string;
}

/**
 * Extracts representative frames and metadata from a video File, Blob, or URL in the browser
 */
export async function extractRepresentativeVideoFrames(
  source: File | Blob | string,
  filename: string,
  mode: VideoAnalysisMode = 'FAST'
): Promise<ClientExtractionResult> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Client video extraction requires a browser environment.');
  }

  // Handle source parameter edge cases (e.g. deserialized draft objects)
  let resolvedSource: Blob | string = source as any;
  if (typeof source !== 'string' && !(source instanceof Blob)) {
    if (source && typeof (source as any).url === 'string') {
      resolvedSource = (source as any).url;
    } else if (source && typeof (source as any).videoUrl === 'string') {
      resolvedSource = (source as any).videoUrl;
    } else {
      throw new Error('Invalid video source provided for frame extraction: expected File, Blob, or URL string.');
    }
  }

  await extractorSemaphore.acquire();
  let objectUrl: string | null = null;
  let videoEl: HTMLVideoElement | null = null;

  try {
    videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.preload = 'auto';

    // Off-screen attachment prevents Chromium / WebKit decoder stalling for off-DOM video elements
    videoEl.style.position = 'fixed';
    videoEl.style.top = '-9999px';
    videoEl.style.left = '-9999px';
    videoEl.style.width = '1px';
    videoEl.style.height = '1px';
    videoEl.style.opacity = '0';
    videoEl.style.pointerEvents = 'none';
    if (document.body) {
      document.body.appendChild(videoEl);
    }

    // 1. Wait for video metadata and ready state to load
    await new Promise<void>((resolve, reject) => {
      if (!videoEl) return reject(new Error('Video element destroyed'));

      let isFinished = false;
      const timeout = setTimeout(() => {
        if (isFinished) return;
        isFinished = true;
        reject(
          new Error(
            'Video metadata loading timed out (15s). Ensure the video is encoded in a supported browser codec (MP4/H.264 or WebM) and the network transfer completed.'
          )
        );
      }, 15000);

      const checkMetadataReady = () => {
        if (isFinished) return;
        if (
          videoEl &&
          videoEl.videoWidth > 0 &&
          videoEl.videoHeight > 0 &&
          Number.isFinite(videoEl.duration) &&
          videoEl.duration > 0
        ) {
          isFinished = true;
          clearTimeout(timeout);
          resolve();
        }
      };

      videoEl.onloadedmetadata = checkMetadataReady;
      videoEl.onloadeddata = checkMetadataReady;
      videoEl.oncanplay = checkMetadataReady;

      videoEl.onerror = () => {
        if (isFinished) return;
        isFinished = true;
        clearTimeout(timeout);
        const err = videoEl?.error;
        let detail = 'Browser failed to load video. Ensure the video format is supported (MP4/H.264, WebM).';
        if (err) {
          if (err.code === 4) { // MEDIA_ERR_SRC_NOT_SUPPORTED
            detail = 'Video source or codec is not supported by your browser (H.265/HEVC is not supported by standard browser HTML5 video; use MP4/H.264 or WebM).';
          } else if (err.code === 3) { // MEDIA_ERR_DECODE
            detail = 'Browser encountered an internal decoder error while reading video frames. The file or codec stream may be corrupt.';
          } else if (err.code === 2) { // MEDIA_ERR_NETWORK
            detail = 'Network error occurred while fetching video media.';
          }
          if (err.message) {
            detail += ` [${err.message}]`;
          }
        }
        reject(new Error(detail));
      };

      // Set source and start loading
      if (typeof resolvedSource === 'string') {
        videoEl.crossOrigin = 'anonymous';
        videoEl.src = resolvedSource;
      } else {
        objectUrl = URL.createObjectURL(resolvedSource);
        videoEl.src = objectUrl;
      }

      videoEl.load();
    });

    const duration = videoEl.duration || 1;
    const width = videoEl.videoWidth || 640;
    const height = videoEl.videoHeight || 360;
    const aspectRatio = classifyAspectRatio(width, height);

    const timestamps = calculateSampleTimestamps(duration, mode);
    const frames: SampledFrame[] = [];

    // Canvas configuration
    const canvas = document.createElement('canvas');
    const MAX_DIMENSION = 640;
    let targetWidth = width;
    let targetHeight = height;

    if (targetWidth > targetHeight) {
      if (targetWidth > MAX_DIMENSION) {
        targetHeight = Math.round((targetHeight * MAX_DIMENSION) / targetWidth);
        targetWidth = MAX_DIMENSION;
      }
    } else {
      if (targetHeight > MAX_DIMENSION) {
        targetWidth = Math.round((targetWidth * MAX_DIMENSION) / targetHeight);
        targetHeight = MAX_DIMENSION;
      }
    }

    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Failed to acquire 2D canvas context for frame rendering.');
    }

    // 2. Sequentially seek and capture each representative frame
    for (const time of timestamps) {
      await new Promise<void>((resolve) => {
        if (!videoEl) return resolve();

        let seekDone = false;
        const seekTimeout = setTimeout(() => {
          if (!seekDone) {
            seekDone = true;
            resolve();
          }
        }, 5000);

        videoEl.onseeked = () => {
          if (!seekDone) {
            seekDone = true;
            clearTimeout(seekTimeout);
            resolve();
          }
        };

        try {
          videoEl.currentTime = Math.min(Math.max(0, time), Math.max(0, duration - 0.05));
        } catch {
          clearTimeout(seekTimeout);
          resolve();
        }
      });

      // Render frame to canvas
      ctx.drawImage(videoEl, 0, 0, targetWidth, targetHeight);

      // Export as optimized JPEG
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');

      frames.push({
        timestamp: Math.round(time * 10) / 10,
        dataUrl,
        base64,
        mimeType: 'image/jpeg',
        width: targetWidth,
        height: targetHeight,
      });
    }

    const fileSize = typeof resolvedSource === 'string' ? 0 : (resolvedSource as Blob).size;
    const fileMime = typeof resolvedSource === 'string' ? 'video/mp4' : ((resolvedSource as Blob).type || 'video/mp4');

    const metadata: VideoUnderstandingMetadata = {
      filename,
      size: fileSize,
      mimeType: fileMime,
      duration,
      width,
      height,
      aspectRatio,
      hasAudio: true, // Standard assumption unless proven silent
      sampledFramesCount: frames.length,
    };

    const thumbnailUrl = frames[0]?.dataUrl || '';

    return {
      metadata,
      frames,
      thumbnailUrl,
    };
  } finally {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    }
    if (videoEl) {
      try {
        videoEl.onloadedmetadata = null;
        videoEl.onloadeddata = null;
        videoEl.oncanplay = null;
        videoEl.onerror = null;
        videoEl.onseeked = null;
        if (videoEl.parentNode) {
          videoEl.parentNode.removeChild(videoEl);
        }
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {}
    }
    extractorSemaphore.release();
  }
}
