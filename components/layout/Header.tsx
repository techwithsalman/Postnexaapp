'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Menu,
  Bell,
  Plus,
  Sparkles,
  Database,
  Check,
} from 'lucide-react';
import {
  INTERNAL_FALLBACK_ROUTE,
  isInternalAppRoute,
  rememberInternalRoute,
  resolveInternalBackTarget,
} from '@/lib/internalNavigation';

const COMPOSER_DRAFT_KEY = 'smos:create-post-composer';

interface HeaderProps {
  onOpenMobileSidebar?: () => void;
  onOpenNotifications?: () => void;
  unreadCount?: number;
  title?: string;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenMobileSidebar,
  onOpenNotifications,
  unreadCount = 0,
  title,
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const [seeding, setSeeding] = useState(false);
  const [seedSuccess, setSeedSuccess] = useState(false);

  useEffect(() => {
    const currentPath = `${pathname}${window.location.search}`;
    if (isInternalAppRoute(currentPath)) {
      rememberInternalRoute(currentPath);
    }
  }, [pathname]);

  const showBackButton =
    isInternalAppRoute(pathname) && pathname !== INTERNAL_FALLBACK_ROUTE;

  const handleInternalBack = () => {
    const currentPath = `${pathname}${window.location.search}`;
    router.push(resolveInternalBackTarget(currentPath));
  };

  const handleSeedDemo = async () => {
    try {
      setSeeding(true);
      window.sessionStorage.removeItem(COMPOSER_DRAFT_KEY);
      window.localStorage.removeItem(COMPOSER_DRAFT_KEY);
      const res = await fetch('/api/seed', { method: 'POST' });
      if (res.ok) {
        setSeedSuccess(true);
        setTimeout(() => setSeedSuccess(false), 3000);
        if (pathname === '/create-post') {
          window.location.reload();
        } else {
          router.refresh();
        }
      }
    } catch (e) {
      console.error('Seed error:', e);
    } finally {
      setSeeding(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between h-20 px-6 md:px-10 bg-white/95 backdrop-blur-xl border-b border-slate-200 shadow-xs">
      <div className="flex items-center gap-4">
        <button
          onClick={onOpenMobileSidebar}
          className="p-2.5 -ml-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 lg:hidden transition-colors"
          aria-label="Open sidebar"
        >
          <Menu className="w-6 h-6" />
        </button>
        {showBackButton && (
          <button
            type="button"
            onClick={handleInternalBack}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 border border-slate-200 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        )}
        <div className="flex-1 min-w-0">
          <h2 className="text-lg sm:text-xl md:text-2xl font-black text-slate-900 tracking-tight truncate">
            {title || 'Dashboard Overview'}
          </h2>
        </div>
      </div>

      <div className="flex items-center gap-3 sm:gap-4">
        {process.env.NODE_ENV !== 'production' && (
          <>
            {/* Quick Seed Demo Data */}
            <button
              onClick={handleSeedDemo}
              disabled={seeding}
              title="Seed realistic demo accounts and scheduled posts"
              className="flex items-center justify-center gap-2 px-2.5 sm:px-4 py-2 text-sm font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-all duration-150 shadow-xs disabled:opacity-50"
            >
              {seeding ? (
                <div className="w-4 h-4 border-2 border-[#F16A21] border-t-transparent rounded-full animate-spin" />
              ) : seedSuccess ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <Database className="w-4 h-4 text-[#F16A21]" />
              )}
              <span className="hidden md:inline">
                {seeding ? 'Seeding...' : seedSuccess ? 'Data Loaded!' : 'Seed Demo Data'}
              </span>
            </button>
          </>
        )}

        {/* Notifications Icon */}
        <button
          onClick={onOpenNotifications}
          className="relative p-2 sm:p-2.5 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          title="Notifications"
        >
          <Bell className="w-5 h-5" />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 sm:top-2 right-1.5 sm:right-2 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F16A21] opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#F16A21]"></span>
            </span>
          )}
        </button>

        {/* Fast Action: Create Post */}
        <Link
          href="/create-post"
          className="flex items-center justify-center gap-2 px-3 sm:px-5 py-2.5 text-sm font-bold rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white shadow-md shadow-orange-500/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
        >
          <Plus className="w-5 h-5 sm:w-4 sm:h-4" />
          <span className="hidden sm:inline">Create Post</span>
        </Link>
      </div>
    </header>
  );
};


