import { NextResponse } from 'next/server';
import { requireSuperAdmin, adminErrorResponse } from '@/lib/super-admin';
import { syncR2BucketCors, isR2Configured, getR2BucketName } from '@/lib/storage/r2';

export async function POST(): Promise<NextResponse> {
  try {
    await requireSuperAdmin();

    if (!isR2Configured()) {
      return NextResponse.json(
        { success: false, error: 'Cloudflare R2 is not configured in environment variables.' },
        { status: 400 }
      );
    }

    const result = await syncR2BucketCors();
    return NextResponse.json({
      success: result.success,
      bucket: getR2BucketName(),
      origins: result.origins,
      error: result.error,
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function GET(): Promise<NextResponse> {
  try {
    await requireSuperAdmin();
    return NextResponse.json({
      isConfigured: isR2Configured(),
      bucket: getR2BucketName(),
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
