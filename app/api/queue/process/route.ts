import { NextRequest, NextResponse } from 'next/server';
import { processDueScheduledPosts } from '@/lib/queue/worker';
import { isAuthorizedCronRequest } from '@/lib/queue/cron-auth';
import prisma from '@/lib/prisma';

async function handleQueueProcessing(req: NextRequest) {
  try {
    if (!isAuthorizedCronRequest(req)) {
      console.warn(`[QUEUE PROCESSOR] Unauthorized cron trigger attempt from ${req.ip || 'unknown IP'}`);
      return NextResponse.json(
        { error: 'Unauthorized cron trigger. Valid Authorization Bearer or secret parameter required.' },
        { status: 401 }
      );
    }

    const callerSource = req.headers.get('x-cron-source') || 'external-or-cron';
    console.log(`[QUEUE PROCESSOR] Authorized trigger received (source: ${callerSource}) at ${new Date().toISOString()}`);

    const result = await processDueScheduledPosts();

    // Record verified scheduler heartbeat for operational observability & health checks
    const defaultWorkspace = await prisma.workspace.findFirst({ select: { id: true } });
    if (defaultWorkspace) {
      await prisma.activityLog.create({
        data: {
          workspaceId: defaultWorkspace.id,
          action: 'SCHEDULER_HEARTBEAT',
          details: `Authenticated trigger processed from ${callerSource}`,
          metadata: JSON.stringify({
            processedCount: result.processedCount,
            overdueSkippedCount: result.overdueSkippedCount,
            callerSource,
            timestamp: new Date().toISOString(),
          }),
        },
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...result,
    });
  } catch (error: any) {
    console.error('[QUEUE PROCESSOR] Unhandled error during scheduled post processing:', error);
    return NextResponse.json(
      { error: error?.message || 'Queue processing error', timestamp: new Date().toISOString() },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleQueueProcessing(req);
}

export async function POST(req: NextRequest) {
  return handleQueueProcessing(req);
}
