import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { SampledFrame, VideoUnderstandingMetadata, VideoAnalysisMode } from './types';
import { calculateSampleTimestamps, classifyAspectRatio } from './client-frame-extractor';
import { getEnv } from '@/lib/env';

/**
 * Checks whether FFmpeg executable is available in PATH or custom FFMPEG_PATH
 */
export function getFfmpegBinaryPath(): string | null {
  const customPath = getEnv('FFMPEG_PATH', '');
  if (customPath && fs.existsSync(customPath)) {
    return customPath;
  }
  return null;
}

export async function isFfmpegAvailable(): Promise<boolean> {
  const custom = getFfmpegBinaryPath();
  if (custom) return true;

  return new Promise((resolve) => {
    try {
      const proc = spawn('ffmpeg', ['-version']);
      proc.on('error', () => resolve(false));
      proc.on('close', (code) => resolve(code === 0));
    } catch {
      resolve(false);
    }
  });
}

/**
 * Extracts representative frames using server-side FFmpeg if available
 */
export async function extractFramesWithFfmpeg(
  inputVideoPath: string,
  mode: VideoAnalysisMode = 'FAST'
): Promise<{ frames: SampledFrame[]; duration: number; aspectRatio: '16:9' | '9:16' | '1:1' | '4:5' | 'other' } | null> {
  const available = await isFfmpegAvailable();
  if (!available) {
    return null;
  }

  const ffmpegCmd = getFfmpegBinaryPath() || 'ffmpeg';
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'postnexa-ffmpeg-'));

  try {
    // 1. Probe duration and dimensions using ffprobe / ffmpeg
    const info = await new Promise<{ duration: number; width: number; height: number }>((resolve) => {
      const proc = spawn(ffmpegCmd, ['-i', inputVideoPath]);
      let stderr = '';
      proc.stderr.on('data', (d) => {
        stderr += d.toString();
      });
      proc.on('close', () => {
        let duration = 5;
        const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):([\d\.]+)/);
        if (durMatch) {
          duration =
            parseInt(durMatch[1], 10) * 3600 +
            parseInt(durMatch[2], 10) * 60 +
            parseFloat(durMatch[3]);
        }

        let width = 1280;
        let height = 720;
        const dimMatch = stderr.match(/Video:.*?,\s*(\d{2,5})x(\d{2,5})/);
        if (dimMatch) {
          width = parseInt(dimMatch[1], 10);
          height = parseInt(dimMatch[2], 10);
        }

        resolve({ duration, width, height });
      });
    });

    const timestamps = calculateSampleTimestamps(info.duration, mode);
    const frames: SampledFrame[] = [];

    // 2. Extract each representative frame as JPEG scaled to 640 max
    for (let i = 0; i < timestamps.length; i++) {
      const time = timestamps[i];
      const outputPath = path.join(tempDir, `frame_${i}.jpg`);

      await new Promise<void>((resolve) => {
        const args = [
          '-ss',
          time.toFixed(2),
          '-i',
          inputVideoPath,
          '-frames:v',
          '1',
          '-vf',
          'scale=640:-1',
          '-q:v',
          '3',
          '-y',
          outputPath,
        ];
        const proc = spawn(ffmpegCmd, args);
        proc.on('close', (code) => {
          if (code === 0 && fs.existsSync(outputPath)) {
            resolve();
          } else {
            resolve();
          }
        });
        proc.on('error', () => resolve());
      });

      if (fs.existsSync(outputPath)) {
        const fileBuf = fs.readFileSync(outputPath);
        const base64 = fileBuf.toString('base64');
        frames.push({
          timestamp: time,
          base64,
          dataUrl: `data:image/jpeg;base64,${base64}`,
          mimeType: 'image/jpeg',
        });
      }
    }

    const aspectRatio = classifyAspectRatio(info.width, info.height);

    return {
      frames,
      duration: info.duration,
      aspectRatio,
    };
  } catch (err) {
    console.warn('[FFmpeg Extraction Warning]', err);
    return null;
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}
