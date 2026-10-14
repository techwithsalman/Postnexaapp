import { NextRequest, NextResponse } from 'next/server';
import { getCsrfTokenForRequest } from '@/lib/csrf';

export async function GET(req: NextRequest) {
  const token = getCsrfTokenForRequest(req);
  if (!token) {
    return NextResponse.json({ error: 'Unauthorized or no session' }, { status: 401 });
  }

  const res = NextResponse.json({ csrfToken: token });
  res.cookies.set('postnexa_csrf_token', token, {
    path: '/',
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  return res;
}
