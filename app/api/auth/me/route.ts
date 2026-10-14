import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getCurrentUser, getSession, AUTH_COOKIE_NAME } from '@/lib/auth';
import { generateCsrfToken } from '@/lib/csrf';
import prisma from '@/lib/prisma';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const session = await getSession();
    const token = session ? generateCsrfToken(cookies().get(AUTH_COOKIE_NAME)?.value || '') : null;

    const res = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        avatarUrl: user.avatarUrl,
        systemRole: user.systemRole,
        status: user.status,
      },
      activeWorkspace: user.activeWorkspace,
      csrfToken: token,
    });

    if (token) {
      res.cookies.set('postnexa_csrf_token', token, {
        path: '/',
        httpOnly: false,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });
    }

    return res;
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { firstName, lastName, workspaceName, timezone } = body;

    // Strict security guard: Never allow mutating email, systemRole, or id
    const updateData: { firstName?: string; lastName?: string } = {};
    if (typeof firstName === 'string' && firstName.trim()) {
      updateData.firstName = firstName.trim();
    }
    if (typeof lastName === 'string' && lastName.trim()) {
      updateData.lastName = lastName.trim();
    }

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: updateData,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        avatarUrl: true,
        systemRole: true,
        status: true,
      },
    });

    let updatedWorkspace = user.activeWorkspace;
    if (user.activeWorkspace?.id && (workspaceName || timezone)) {
      const workspaceUpdateData: { name?: string; timezone?: string } = {};
      if (typeof workspaceName === 'string' && workspaceName.trim()) {
        workspaceUpdateData.name = workspaceName.trim();
      }
      if (typeof timezone === 'string' && timezone.trim()) {
        workspaceUpdateData.timezone = timezone.trim();
      }

      if (Object.keys(workspaceUpdateData).length > 0) {
        updatedWorkspace = await prisma.workspace.update({
          where: { id: user.activeWorkspace.id },
          data: workspaceUpdateData,
        });
      }
    }

    return NextResponse.json({
      success: true,
      user: updatedUser,
      activeWorkspace: updatedWorkspace,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to update profile' }, { status: 500 });
  }
}
