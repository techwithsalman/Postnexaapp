/**
 * PostNexa Dedicated Cloudflare Cron Dispatcher Worker
 *
 * Runs on a 1-minute cron schedule and dispatches an authenticated HTTP POST
 * to PostNexa's background queue processing endpoint (/api/queue/process).
 *
 * Security & Reliability Principles:
 * 1. Zero Secret Leakage: Never logs or reflects CRON_SECRET or credentials.
 * 2. Timeout Resilience: Implements strict 25-second AbortSignal timeout to prevent Worker hangs.
 * 3. Idempotency: The receiving /api/queue/process handles atomic DB locking and overdue policy.
 * 4. Structured Operational Logging: Logs execution times, HTTP statuses, and queue metrics.
 */

export interface Env {
  APP_URL: string;
  CRON_SECRET: string;
  DISPATCH_TIMEOUT_MS?: string;
}

export interface ScheduledEvent {
  cron: string;
  scheduledTime: number;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<any>): void;
  passThroughOnException(): void;
}

interface QueueProcessResponse {
  success?: boolean;
  timestamp?: string;
  processedCount?: number;
  overdueSkippedCount?: number;
  results?: Array<{
    contentPostId?: string;
    overallStatus?: string;
    platformResults?: Array<{
      platform?: string;
      status?: string;
      error?: string;
    }>;
  }>;
  error?: string;
}

export default {
  /**
   * Cloudflare Cron Trigger Handler
   * Executes every 1 minute when triggers.crons is active.
   */
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    const startTime = Date.now();
    const scheduledIso = new Date(event.scheduledTime || startTime).toISOString();
    console.log(`[PostNexa Cron Dispatcher] Cron trigger invoked at ${scheduledIso} (cron pattern: "${event.cron}")`);

    if (!env.APP_URL) {
      console.error('[PostNexa Cron Dispatcher] CRITICAL ERROR: APP_URL environment variable is missing.');
      return;
    }

    if (!env.CRON_SECRET) {
      console.error('[PostNexa Cron Dispatcher] CRITICAL ERROR: CRON_SECRET binding is missing.');
      return;
    }

    const baseUrl = env.APP_URL.replace(/\/+$/, '');
    const targetEndpoint = `${baseUrl}/api/queue/process`;
    const timeoutMs = parseInt(env.DISPATCH_TIMEOUT_MS || '25000', 10);

    console.log(`[PostNexa Cron Dispatcher] Dispatching trigger to ${targetEndpoint} (timeout: ${timeoutMs}ms)`);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort('Dispatch timed out'), timeoutMs);

      const response = await fetch(targetEndpoint, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.CRON_SECRET}`,
          'x-cron-secret': env.CRON_SECRET,
          'x-cron-source': 'cloudflare-cron-dispatcher',
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'User-Agent': 'PostNexa-Cron-Dispatcher/2.0',
        },
        body: JSON.stringify({
          source: 'cloudflare-cron-dispatcher',
          scheduledTime: scheduledIso,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const durationMs = Date.now() - startTime;

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Unable to read error response');
        console.error(
          `[PostNexa Cron Dispatcher] Queue processor returned HTTP ${response.status} in ${durationMs}ms. Body: ${errorText.substring(0, 300)}`
        );
        return;
      }

      let data: QueueProcessResponse = {};
      try {
        data = await response.json();
      } catch {
        console.warn(`[PostNexa Cron Dispatcher] Successful HTTP ${response.status} but response was not JSON.`);
      }

      // Operational observability logging
      const processed = data.processedCount ?? 0;
      const skippedOverdue = data.overdueSkippedCount ?? 0;
      const resultList = data.results || [];
      const successfulPosts = resultList.filter((r) => r.overallStatus === 'PUBLISHED' || r.overallStatus === 'SUCCESS').length;
      const partialOrFailed = resultList.filter((r) => r.overallStatus === 'FAILED' || r.overallStatus === 'PARTIALLY_FAILED').length;

      console.log(
        `[PostNexa Cron Dispatcher] Run completed successfully in ${durationMs}ms | Claimed/Processed: ${processed} | Overdue Skipped: ${skippedOverdue} | Published: ${successfulPosts} | Failed/Partial: ${partialOrFailed}`
      );
    } catch (err: any) {
      const durationMs = Date.now() - startTime;
      if (err?.name === 'AbortError' || err === 'Dispatch timed out') {
        console.error(`[PostNexa Cron Dispatcher] Dispatch to ${targetEndpoint} timed out after ${timeoutMs}ms.`);
      } else {
        console.error(`[PostNexa Cron Dispatcher] Network/invocation error after ${durationMs}ms:`, err?.message || err);
      }
    }
  },

  /**
   * Health Check & Status Handler (HTTP GET)
   * Allows verification of the dispatcher worker without triggering the queue.
   */
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method !== 'GET') {
      return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const isSecretBound = !!env.CRON_SECRET;
    const sanitizedAppUrl = env.APP_URL ? env.APP_URL.replace(/\/+$/, '') : 'NOT_CONFIGURED';

    return new Response(
      JSON.stringify({
        service: 'PostNexa Automated Publishing Cron Dispatcher',
        status: 'READY',
        version: '2.0.0',
        architecture: 'Option B: Dedicated Cloudflare Micro-Worker',
        targetEndpoint: `${sanitizedAppUrl}/api/queue/process`,
        hasCronSecret: isSecretBound,
        timestamp: new Date().toISOString(),
      }, null, 2),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    );
  },
};
