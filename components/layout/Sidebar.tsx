'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  PlusCircle,
  Layers,
  Calendar,
  Clock,
  CheckCircle2,
  Share2,
  BarChart3,
  MessageCircle,
  Users,
  CreditCard,
  Settings,
  LogOut,
  ChevronRight,
  ShieldCheck,
  X,
  Palette,
  FileImage,
} from 'lucide-react';

interface SidebarProps {
  user?: {
    firstName: string;
    lastName: string;
    email: string;
    systemRole?: string;
  };
  workspace?: {
    name: string;
    plan: string;
  };
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
}

const navItems = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Create Post', href: '/create-post', icon: PlusCircle },
  { label: 'AI Content Studio', href: '/studio', icon: Palette, badge: 'New' },
  { label: 'Media Library', href: '/media', icon: FileImage },
  { label: 'Bulk Upload', href: '/bulk-upload', icon: Layers },
  { label: 'Content Calendar', href: '/calendar', icon: Calendar },
  { label: 'Scheduled Posts', href: '/scheduled', icon: Clock },
  { label: 'Published Posts', href: '/published', icon: CheckCircle2 },
  { label: 'Connected Accounts', href: '/accounts', icon: Share2 },
  { label: 'Analytics', href: '/analytics', icon: BarChart3 },
  { label: 'Instagram Auto DM', href: '/instagram-auto-dm', icon: MessageCircle, badge: 'Beta' },
  { label: 'Facebook Auto DM', href: '/facebook-auto-dm', icon: MessageCircle, badge: 'Beta' },
  { label: 'Team', href: '/team', icon: Users },
  { label: 'Billing', href: '/billing', icon: CreditCard },
  { label: 'Settings', href: '/settings', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  workspace,
  isOpenMobile,
  onCloseMobile,
}) => {
  const pathname = usePathname();
  const router = useRouter();
  const [hydratedUser, setHydratedUser] = useState(user);
  const [hydratedWorkspace, setHydratedWorkspace] = useState(workspace);

  useEffect(() => {
    if (user && workspace) return;

    fetch('/api/auth/me')
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (!data) return;
        setHydratedUser(data.user);
        setHydratedWorkspace(data.activeWorkspace);
      })
      .catch(() => {
        // Sidebar identity is decorative; protected APIs still enforce access.
      });
  }, [user, workspace]);

  const resolvedUser = user || hydratedUser;
  const resolvedWorkspace = workspace || hydratedWorkspace;
  const isSuperAdmin = resolvedUser?.systemRole === 'SUPER_ADMIN';

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpenMobile && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm lg:hidden transition-opacity"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 flex flex-col w-72 bg-white border-r border-slate-200 shadow-lg lg:shadow-none transition-transform duration-300 ease-in-out lg:translate-x-0 ${
          isOpenMobile ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between px-6 h-20 border-b border-slate-100 bg-white">
          <Link href="/dashboard" className="flex flex-col group">
            <div className="flex items-center gap-2">
              <img
                src="/postnexa-logo.png"
                alt="PostNexa"
                className="h-8 w-auto object-contain transition-transform group-hover:scale-[1.02]"
              />
            </div>
            <span className="text-[10px] font-semibold text-slate-600 tracking-tight mt-0.5 ml-1">
              Developed by Tech With Salman
            </span>
          </Link>
          {/* Close button for mobile */}
          {isOpenMobile && (
            <button
              onClick={onCloseMobile}
              className="lg:hidden p-2 -mr-2 text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Workspace Quick Switcher */}
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/50">
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-200/80 shadow-xs hover:border-orange-200 transition-colors">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-8 h-8 rounded-lg bg-[#FFF4EE] text-[#F16A21] flex items-center justify-center text-sm font-bold shrink-0 border border-orange-200">
                {resolvedWorkspace?.name?.charAt(0) || 'W'}
              </div>
              <div className="truncate">
                <p className="text-xs font-bold text-slate-800 truncate">
                  {resolvedWorkspace?.name || 'My Workspace'}
                </p>
                <p className="text-[11px] text-[#F16A21] font-semibold capitalize">
                  {resolvedWorkspace?.plan || 'Free'} Plan
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
          </div>
        </div>

        {/* Navigation Links */}
        <div className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onCloseMobile}
                className={`group flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 ${
                  isActive
                    ? 'bg-[#FFF4EE] text-[#F16A21] font-bold shadow-xs border border-orange-200/70'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 transition-colors ${
                      isActive
                        ? 'text-[#F16A21]'
                        : 'text-slate-600 group-hover:text-slate-700'
                    }`}
                  />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
                      isActive
                        ? 'bg-white text-[#F16A21] border border-orange-200'
                        : 'bg-orange-50 text-[#F16A21] border border-orange-100'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}

          {isSuperAdmin && (
            <Link
              href="/super-admin"
              onClick={onCloseMobile}
              className={`group flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 ${
                pathname.startsWith('/super-admin')
                  ? 'bg-amber-100 text-amber-900 font-bold border border-amber-300 shadow-xs'
                  : 'text-amber-800 hover:text-amber-900 hover:bg-amber-50/70'
              }`}
            >
              <div className="flex items-center gap-3">
                <ShieldCheck className="w-4 h-4 text-amber-600" />
                <span>Super Admin</span>
              </div>
            </Link>
          )}
        </div>

        {/* User Profile & Logout */}
        <div className="p-3.5 border-t border-slate-100 bg-slate-50/70">
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-200/80 shadow-xs">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#F16A21] to-[#E65B16] text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                {resolvedUser?.firstName?.charAt(0) || 'U'}
              </div>
              <div className="truncate">
                <p className="text-xs font-bold text-slate-800 truncate">
                  {resolvedUser?.firstName} {resolvedUser?.lastName}
                </p>
                <p className="text-[11px] text-slate-600 truncate">{resolvedUser?.email}</p>
              </div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="p-1.5 rounded-lg text-slate-600 hover:text-red-600 hover:bg-red-50 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};



