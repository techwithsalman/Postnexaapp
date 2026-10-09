'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BarChart3,
  CreditCard,
  Database,
  DollarSign,
  FileText,
  HeartPulse,
  LayoutDashboard,
  ListChecks,
  Settings,
  ShieldCheck,
  Users,
  WalletCards,
  Menu,
  X
} from 'lucide-react';

const adminNavItems = [
  { label: 'Overview', href: '/super-admin', icon: LayoutDashboard },
  { label: 'Users', href: '/super-admin/users', icon: Users },
  { label: 'Workspaces', href: '/super-admin/workspaces', icon: Database },
  { label: 'Plans', href: '/super-admin/plans', icon: ListChecks },
  { label: 'Subscriptions', href: '/super-admin/subscriptions', icon: CreditCard },
  { label: 'Payments', href: '/super-admin/payments', icon: WalletCards },
  { label: 'Billing', href: '/super-admin/billing', icon: DollarSign },
  { label: 'Usage', href: '/super-admin/usage', icon: BarChart3 },
  { label: 'Publishing', href: '/super-admin/publishing', icon: FileText },
  { label: 'Activity Logs', href: '/super-admin/activity', icon: Activity },
  { label: 'System Health', href: '/super-admin/system-health', icon: HeartPulse },
  { label: 'Settings', href: '/super-admin/settings', icon: Settings },
];

interface SuperAdminShellProps {
  children: React.ReactNode;
  user: {
    firstName: string;
    lastName: string;
    email: string;
  };
}

export function SuperAdminShell({ children, user }: SuperAdminShellProps) {
  const pathname = usePathname();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  
  React.useEffect(() => {
    if (mobileSidebarOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [mobileSidebarOpen]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#181E23] flex">
      {/* Mobile Backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed left-0 top-0 bottom-0 z-50 w-72 bg-white border-r border-slate-200 flex flex-col shadow-lg lg:shadow-none transition-transform duration-300 lg:translate-x-0 ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-20 px-6 flex items-center justify-between gap-3 border-b border-slate-100 bg-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFF4EE] text-[#F16A21] flex items-center justify-center border border-orange-200 shadow-xs">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-base font-black text-slate-900 tracking-tight">Super Admin</p>
              <p className="text-[11px] text-[#F16A21] font-bold uppercase tracking-wider">PostNexa</p>
            </div>
          </div>
          <button
            onClick={() => setMobileSidebarOpen(false)}
            className="lg:hidden p-2 -mr-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {adminNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href || (item.href !== '/super-admin' && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileSidebarOpen(false)}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  isActive
                    ? 'bg-[#FFF4EE] text-[#F16A21] font-bold border border-orange-200 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-[#F16A21]' : 'text-slate-500'}`} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-slate-100 bg-slate-50">
          <Link
            href="/dashboard"
            className="block mb-2.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 text-center shadow-xs transition-colors"
          >
            Back to App
          </Link>
          <div className="p-2.5 rounded-xl bg-white border border-slate-200/80 shadow-xs">
            <p className="text-xs font-bold text-slate-800 truncate">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-[11px] text-slate-600 truncate mt-0.5">{user.email}</p>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 lg:pl-72 w-full">
        <div className="sticky top-0 z-30 h-20 px-6 lg:px-8 flex items-center justify-between border-b border-slate-200 bg-white/95 backdrop-blur-xl shadow-xs">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="p-2.5 -ml-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 lg:hidden transition-colors"
              aria-label="Open sidebar"
            >
              <Menu className="w-6 h-6" />
            </button>
            <div>
              <p className="text-[10px] md:text-xs font-bold uppercase tracking-wider text-[#F16A21]">System Control</p>
              <h1 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight truncate">SaaS Administration</h1>
            </div>
          </div>
          <div className="hidden sm:block px-3.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold shrink-0">
            Server Guard Active
          </div>
        </div>

        <div className="flex-1 p-4 md:p-8 max-w-[1500px] w-full mx-auto overflow-x-hidden">{children}</div>
      </main>
    </div>
  );
}

