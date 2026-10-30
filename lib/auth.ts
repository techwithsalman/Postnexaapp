import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { cookies } from 'next/headers';
import prisma from './prisma';

function sanitizeSecret(val: string | undefined): string {
  if (!val) return '';
  let str = val.trim();
  if (
    (str.startsWith('"') && str.endsWith('"')) ||
    (str.startsWith("'") && str.endsWith("'"))
  ) {
    str = str.slice(1, -1).trim();
  }
  return str;
}

export function getAuthSecret(): string {
  let secret = process.env.AUTH_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    try {
      const g = globalThis as any;
      const cfContext = g[Symbol.for('__cloudflare-context__')] || g.__cf_context__;
      if (cfContext?.env?.AUTH_SECRET) {
        secret = cfContext.env.AUTH_SECRET;
      } else if (cfContext?.env?.JWT_SECRET) {
        secret = cfContext.env.JWT_SECRET;
      } else if (g.env?.AUTH_SECRET) {
        secret = g.env.AUTH_SECRET;
      } else if (g.env?.JWT_SECRET) {
        secret = g.env.JWT_SECRET;
      }
    } catch {
      // Not in Cloudflare request context
    }
  }
  return sanitizeSecret(secret) || 'social-media-os-dev-super-secure-session-secret-key-32chars';
}

export const AUTH_COOKIE_NAME = 'smos_session_token';

export interface SessionPayload {
  userId: string;
  email: string;
  workspaceId: string;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signSessionToken(payload: SessionPayload): string {
  return jwt.sign(payload, getAuthSecret(), { expiresIn: '7d' });
}

export function verifySessionToken(token: string): SessionPayload | null {
  try {
    return jwt.verify(token, getAuthSecret()) as SessionPayload;
  } catch {
    return null;
  }
}

export async function getSession(req?: any): Promise<SessionPayload | null> {
  let token: string | undefined;
  if (req && req.cookies) {
    if (typeof req.cookies.get === 'function') {
      token = req.cookies.get(AUTH_COOKIE_NAME)?.value;
    } else if (typeof req.cookies === 'object') {
      token = req.cookies[AUTH_COOKIE_NAME];
    }
  }
  if (!token) {
    try {
      const cookieStore = cookies();
      token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
    } catch {
      // Not in request scope or cookies() threw
    }
  }
  if (!token) return null;
  return verifySessionToken(token);
}

export async function getCurrentUser() {
  const session = await getSession();
  if (!session) return null;

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        avatarUrl: true,
        systemRole: true,
        status: true,
        createdAt: true,
        workspaces: {
          include: {
            workspace: true,
          },
        },
      },
    });

    if (!user) {
      try {
        cookies().delete(AUTH_COOKIE_NAME);
      } catch (e) {}
      return null;
    }

    const targetSuperAdmin = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    if (targetSuperAdmin && user.email?.trim().toLowerCase() === targetSuperAdmin && user.systemRole !== 'SUPER_ADMIN') {
      await prisma.user.update({
        where: { id: user.id },
        data: { systemRole: 'SUPER_ADMIN' }
      });
      user.systemRole = 'SUPER_ADMIN';
    }

    // One-time backfill for salmankhan03312545937@gmail.com
    if (user.email === 'salmankhan03312545937@gmail.com') {
      const workspace = user.workspaces[0]?.workspace;
      if (workspace) {
        const sub = await prisma.subscription.findFirst({
          where: { workspaceId: workspace.id, source: 'MANUAL', planTier: 'STARTER' }
        });
        if (sub && !sub.currentPeriodEnd) {
          const now = new Date();
          const newEnd = new Date(sub.startedAt || now);
          newEnd.setMonth(newEnd.getMonth() + 1);
          
          await prisma.subscription.update({
            where: { id: sub.id },
            data: { currentPeriodEnd: newEnd, currentPeriodStart: sub.startedAt || now }
          });
          
          const existingTx = await prisma.paymentTransaction.findFirst({
            where: { workspaceId: workspace.id, provider: 'MANUAL' }
          });
          
          if (!existingTx) {
            await prisma.paymentTransaction.create({
              data: {
                workspaceId: workspace.id,
                planId: sub.planId,
                amount: 24, // $24
                currency: 'USD',
                provider: 'MANUAL',
                status: 'PAID',
                paidAt: sub.startedAt || now,
                notes: 'Backfilled from previous STARTER assignment'
              }
            });
          }
        }
      }
    }


    const activeWorkspace =
      user.workspaces.find((w) => w.workspaceId === session.workspaceId)?.workspace ||
      user.workspaces[0]?.workspace;

    if (!activeWorkspace) {
      try {
        cookies().delete(AUTH_COOKIE_NAME);
      } catch (e) {}
      return null;
    }

    return {
      ...user,
      activeWorkspace,
    };
  } catch (error) {
    return null;
  }
}
