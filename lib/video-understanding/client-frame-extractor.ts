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

  await extractorSemaphore.acquire();
  let objectUrl: string | null = null;
  let videoEl: HTMLVideoElement | null = null;

  try {
    videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.preload = 'auto';

    if (typeof source === 'string') {
      videoEl.crossOrigin = 'anonymous';
      videoEl.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      videoEl.src = objectUrl;
    }

    // 1. Wait for video metadata to load (duration, dimensions)
    await new Promise<void>((resolve, reject) => {
      if (!videoEl) return reject(new Error('Video element destroyed'));

      const timeout = setTimeout(() => {
        reject(new Error('Video metadata loading timed out. The file may be corrupt or an unsupported codec.'));
      }, 15000);

      videoEl.onloadedmetadata = () => {
        clearTimeout(timeout);
        resolve();
      };

      videoEl.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('Browser failed to load video. Ensure the video format is supported (MP4/H.264, WebM).'));
      };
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

        const seekTimeout = setTimeout(() => resolve(), 5000);
        videoEl.onseeked = () => {
          clearTimeout(seekTimeout);
          resolve();
        };
        videoEl.currentTime = time;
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

    const fileSize = typeof source === 'string' ? 0 : source.size;
    const fileMime = typeof source === 'string' ? 'video/mp4' : (source.type || 'video/mp4');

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
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {}
    }
    extractorSemaphore.release();
  }
}
