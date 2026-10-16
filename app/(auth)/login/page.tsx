'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, Mail, ArrowRight, Eye, EyeOff, Sparkles } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, rememberMe }),
      });

      let data: any = {};
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        data = await res.json();
      } else {
        const text = await res.text();
        console.warn('Non-JSON response received from /api/auth/login:', text);
        throw new Error(res.ok ? 'Unexpected response format from server.' : `Server error (${res.status}). Please try again.`);
      }

      if (!res.ok) {
        throw new Error(data.error || 'Login failed');
      }

      router.push('/dashboard');
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Invalid credentials');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDemo = async () => {
    setEmail('demo@socialos.dev');
    setPassword('demo123456');

    setLoading(true);
    setError('');

    try {
      const attemptLogin = async () => {
        const r = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'demo@socialos.dev',
            password: 'demo123456',
            rememberMe: true,
          }),
        });
        const cType = r.headers.get('content-type') || '';
        const d = cType.includes('application/json') ? await r.json() : {};
        return { ok: r.ok, status: r.status, data: d };
      };

      let res = await attemptLogin();

      if (!res.ok) {
        const signupRes = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firstName: 'Alex',
            lastName: 'Rivera',
            email: 'demo@socialos.dev',
            password: 'demo123456',
            confirmPassword: 'demo123456',
          }),
        });

        if (signupRes.ok) {
          try {
            await fetch('/api/seed', { method: 'POST' });
          } catch {}
        }

        res = await attemptLogin();
      }

      if (res.ok) {
        router.push('/dashboard');
        router.refresh();
      } else {
        throw new Error(res.data?.error || 'Demo login failed');
      }
    } catch (err: any) {
      setError(err.message || 'Demo initialization failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full relative overflow-x-hidden flex items-center justify-center font-sans">
      {/* External font for handwritten note */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&display=swap"
      />

      {/* Official PostNexa Background Layer */}
      <div className="fixed inset-0 -z-10 pointer-events-none select-none">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/postnexa-login-bg.png"
          alt=""
          className="w-full h-full object-cover object-center"
        />
      </div>

      {/* Main Container */}
      <div className="max-w-7xl mx-auto w-full px-6 sm:px-8 lg:px-12 py-10 lg:py-16 min-h-screen flex flex-col lg:flex-row items-center justify-between gap-12 lg:gap-16 relative z-10">
        
        {/* Left Section: Branding, Headline & Platform Icons */}
        <div className="w-full lg:w-1/2 flex flex-col justify-center pt-4 lg:pt-0">
          {/* Logo */}
          <Link href="/" className="inline-block transition-transform hover:scale-102">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/postnexa-logo.png"
              alt="PostNexa"
              className="h-10 sm:h-12 w-auto object-contain"
            />
          </Link>

          {/* Small Orange Accent Bar */}
          <div className="w-7 h-1 bg-[#F16A21] rounded-full mt-8 sm:mt-10 mb-5" />

          {/* Headline */}
          <h1 className="text-3xl sm:text-4xl lg:text-[46px] xl:text-[52px] font-black tracking-tight text-slate-900 leading-[1.12]">
            <span className="block text-2xl sm:text-3xl lg:text-[34px] xl:text-[38px] font-bold text-slate-900 mb-1">
              Your Smarter
            </span>
            <span className="block text-slate-900">
              Social Media
            </span>
            <span className="block text-[#F16A21]">
              Workspace
            </span>
          </h1>

          {/* Subtitle / Description */}
          <p className="mt-5 text-slate-600 text-sm sm:text-base lg:text-lg max-w-lg leading-relaxed font-normal">
            Plan, schedule, and broadcast across Facebook, Instagram, YouTube, TikTok, LinkedIn, and more — all from one place.
          </p>

          {/* Social Platform Icons Row */}
          <div className="mt-8 flex items-center gap-3 sm:gap-3.5 flex-wrap">
            {/* Facebook */}
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-center transition-all hover:-translate-y-0.5 hover:shadow-sm"
              title="Facebook"
            >
              <svg className="w-6 h-6 text-[#1877F2]" fill="currentColor" viewBox="0 0 24 24">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
              </svg>
            </div>

            {/* Instagram */}
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-center transition-all hover:-translate-y-0.5 hover:shadow-sm"
              title="Instagram"
            >
              <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none">
                <defs>
                  <radialGradient id="pn-ig-grad" cx="20%" cy="100%" r="150%">
                    <stop offset="0%" stopColor="#fdf497" />
                    <stop offset="5%" stopColor="#fdf497" />
                    <stop offset="45%" stopColor="#fd5949" />
                    <stop offset="60%" stopColor="#d6249f" />
                    <stop offset="90%" stopColor="#285AEB" />
                  </radialGradient>
                </defs>
                <rect x="2" y="2" width="20" height="20" rx="5" stroke="url(#pn-ig-grad)" strokeWidth="2.2" />
                <circle cx="12" cy="12" r="4.2" stroke="url(#pn-ig-grad)" strokeWidth="2.2" />
                <circle cx="17.5" cy="6.5" r="1.3" fill="url(#pn-ig-grad)" />
              </svg>
            </div>

            {/* YouTube */}
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-center transition-all hover:-translate-y-0.5 hover:shadow-sm"
              title="YouTube"
            >
              <svg className="w-6 h-6 text-[#FF0000]" fill="currentColor" viewBox="0 0 24 24">
                <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
              </svg>
            </div>

            {/* TikTok */}
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-center transition-all hover:-translate-y-0.5 hover:shadow-sm"
              title="TikTok"
            >
              <svg className="w-5 h-5 text-black" fill="currentColor" viewBox="0 0 24 24">
                <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.29 0 .58.04.86.12V9.32a6.34 6.34 0 0 0-6.62 6.13 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V9.08a8.31 8.31 0 0 0 4.99 1.63v-3.52c-.63 0-1.24-.17-1.8-.5z" />
              </svg>
            </div>

            {/* LinkedIn */}
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-center transition-all hover:-translate-y-0.5 hover:shadow-sm"
              title="LinkedIn"
            >
              <svg className="w-5 h-5 text-[#0A66C2]" fill="currentColor" viewBox="0 0 24 24">
                <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z"/>
              </svg>
            </div>

            {/* X (formerly Twitter) */}
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-center transition-all hover:-translate-y-0.5 hover:shadow-sm"
              title="X"
            >
              <svg className="w-4 h-4 text-black" fill="currentColor" viewBox="0 0 24 24">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
              </svg>
            </div>
          </div>

          {/* Handwritten Annotation & Curved Arrow */}
          <div className="mt-6 ml-14 sm:ml-28 flex items-start gap-2.5">
            <svg
              className="w-10 h-8 sm:w-12 sm:h-9 text-[#F16A21] shrink-0 transform -rotate-3"
              viewBox="0 0 60 40"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M50 36C38 22 25 12 6 8M6 8L15 5M6 8L13 16"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div
              className="text-slate-600 font-semibold text-lg sm:text-xl leading-tight -rotate-3 select-none"
              style={{ fontFamily: "'Caveat', cursive, sans-serif" }}
            >
              Manage<br />
              All Your Channels<br />
              In One Place
            </div>
          </div>
        </div>

        {/* Right Section: Login Card */}
        <div className="w-full lg:w-[460px] xl:w-[480px] shrink-0 flex flex-col items-center">
          <div className="bg-white w-full rounded-[28px] sm:rounded-[32px] p-7 sm:p-9 md:p-10 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.06),0_10px_25px_-5px_rgba(241,106,33,0.04)] border border-slate-100">
            {/* Card Logo */}
            <div className="flex justify-center mb-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/postnexa-logo.png"
                alt="PostNexa"
                className="h-8 sm:h-9 w-auto object-contain"
              />
            </div>

            {/* Welcome Heading & Subtitle */}
            <div className="text-center mb-6">
              <h2 className="text-2xl sm:text-[26px] font-black text-slate-900 tracking-tight">
                Welcome to PostNexa
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-500 font-normal">
                Your smarter social media workspace starts here.
              </p>
            </div>

            {/* Error Message Banner */}
            {error && (
              <div className="mb-5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Login Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Email Address Field */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="alex@company.com"
                    className="block w-full pl-10 pr-3.5 py-3 text-sm bg-slate-50/70 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] focus:bg-white transition-all shadow-xs"
                  />
                </div>
              </div>

              {/* Password Field */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="block w-full pl-10 pr-10 py-3 text-sm bg-slate-50/70 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F16A21]/20 focus:border-[#F16A21] focus:bg-white transition-all shadow-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Options Row: Remember Me & Forgot Password */}
              <div className="flex items-center justify-between text-xs sm:text-sm pt-1">
                <label className="flex items-center gap-2 text-slate-600 cursor-pointer hover:text-slate-900 transition-colors select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-[#F16A21] focus:ring-[#F16A21] accent-[#F16A21] cursor-pointer"
                  />
                  <span className="font-normal text-slate-700">Remember me</span>
                </label>

                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    alert('Password reset instructions will be sent to your email.');
                  }}
                  className="font-semibold text-[#F16A21] hover:text-[#D95610] hover:underline transition-colors"
                >
                  Forgot password?
                </a>
              </div>

              {/* Sign In Button */}
              <button
                type="submit"
                disabled={loading}
                className="w-full mt-3 flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl sm:rounded-2xl bg-gradient-to-r from-[#F16A21] to-[#EA580C] hover:from-[#E2560E] hover:to-[#D54E05] text-white text-sm sm:text-base font-bold shadow-md shadow-orange-500/25 hover:shadow-lg hover:shadow-orange-500/35 transition-all disabled:opacity-50 active:scale-[0.99]"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Sign In</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {/* Divider */}
            <div className="my-6 flex items-center">
              <div className="w-full border-t border-slate-200"></div>
              <span className="px-3 text-xs text-slate-400 font-bold uppercase tracking-wider">OR</span>
              <div className="w-full border-t border-slate-200"></div>
            </div>

            {/* Continue with Google */}
            <div>
              <a
                href="/api/auth/google"
                className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl sm:rounded-2xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-sm font-bold transition-all shadow-xs active:scale-[0.99]"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                <span>Continue with Google</span>
              </a>
            </div>

            {/* Quick Demo Login (Dev Only) */}
            {process.env.NODE_ENV !== 'production' && (
              <div className="mt-5 pt-5 border-t border-slate-100">
                <button
                  onClick={handleQuickDemo}
                  disabled={loading}
                  type="button"
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#FFF4EE] hover:bg-orange-100 text-[#F16A21] border border-orange-200 text-xs font-bold transition-all"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#F16A21]" />
                  <span>1-Click Instant Demo Login (Dev Only)</span>
                </button>
              </div>
            )}

            {/* Sign Up Link */}
            <div className="mt-6 text-center text-xs sm:text-sm text-slate-500 font-medium">
              Don&apos;t have an account?{' '}
              <Link
                href="/signup"
                className="font-bold text-[#F16A21] hover:text-[#D95610] hover:underline transition-colors ml-0.5"
              >
                Sign Up
              </Link>
            </div>
          </div>

          {/* Attribution Footer */}
          <p className="mt-6 text-center text-xs font-medium text-slate-500">
            Developed by <span className="font-bold text-slate-700">Tech With Salman</span>
          </p>
        </div>

      </div>
    </div>
  );
}
