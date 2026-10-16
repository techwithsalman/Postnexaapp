import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { comparePassword, signSessionToken, AUTH_COOKIE_NAME } from '@/lib/auth';

import { getRateLimit } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const rawIp = req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || 'unknown';
    const ip = rawIp.split(',')[0].trim();
    const rateLimit = getRateLimit(`login_${ip}`, 10, 60 * 1000);
    if (!rateLimit.success) {
      return NextResponse.json({ error: 'Too many attempts, please try again later.' }, { status: 429 });
    }

    const { email, password, rememberMe = false } = await req.json();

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

    try {
      await prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });
    } catch (updateErr) {
      console.warn('Non-fatal: Failed to update user lastActiveAt:', updateErr);
    }

    let primaryWorkspace: any = user.workspaces[0]?.workspace;
    if (!primaryWorkspace) {
      const memberRecord = await prisma.workspaceMember.findFirst({
        where: { userId: user.id },
        include: { workspace: true },
      });
      primaryWorkspace = memberRecord?.workspace;
    }

    if (!primaryWorkspace) {
      const defaultWsSlug = `${(user.firstName || 'user').toLowerCase().replace(/[^a-z0-9]/g, '')}-workspace-${Math.random().toString(36).substring(2, 6)}`;
      primaryWorkspace = await prisma.workspace.create({
        data: {
          name: `${user.firstName || 'My'}'s Workspace`,
          slug: defaultWsSlug,
          plan: 'FREE',
          members: {
            create: {
              userId: user.id,
              role: 'OWNER',
            },
          },
        },
      });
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

    const isRememberMe = Boolean(rememberMe);
    const sessionMaxAge = isRememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24 * 7;

    response.cookies.set(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: sessionMaxAge,
    });

    return response;
  } catch (error: any) {
    console.error('Login Error:', error);
    return new NextResponse(
      JSON.stringify({ error: error?.message || 'Internal server error.' }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
        },
      }
    );
  }
}
