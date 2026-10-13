import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { comparePassword, signSessionToken, AUTH_COOKIE_NAME } from '@/lib/auth';

import { getRateLimit } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get('x-forwarded-for') || 'unknown';
    const rateLimit = getRateLimit(`login_${ip}`, 5, 60 * 1000);
    if (!rateLimit.success) return NextResponse.json({ error: 'Too many attempts, try again later.' }, { status: 429 });

    const { email, password, rememberMe } = await req.json();

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      include: {
        workspaces: {
          include: {
            workspace: true,
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const isValid = await comparePassword(password, user.passwordHash);
    if (!isValid) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const configuredSuperAdmin = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    const shouldPromoteAdmin = Boolean(configuredSuperAdmin && user.email.toLowerCase().trim() === configuredSuperAdmin && user.systemRole !== 'SUPER_ADMIN');

    const updateData: { lastActiveAt: Date; systemRole?: string } = { lastActiveAt: new Date() };
    if (shouldPromoteAdmin) {
      updateData.systemRole = 'SUPER_ADMIN';
      user.systemRole = 'SUPER_ADMIN';
    }

    await prisma.user.update({
      where: { id: user.id },
      data: updateData,
    });

    const primaryWorkspace = user.workspaces[0]?.workspace;
    if (!primaryWorkspace) {
      return NextResponse.json({ error: 'No workspace found for this user.' }, { status: 500 });
    }

    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      workspaceId: primaryWorkspace.id,
    });

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      workspace: {
        id: primaryWorkspace.id,
        name: primaryWorkspace.name,
      },
    });

    response.cookies.set(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24 * 7, // 30 days or 7 days
    });

    return response;
  } catch (error: any) {
    console.error('Login Error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error.' }, { status: 500 });
  }
}
