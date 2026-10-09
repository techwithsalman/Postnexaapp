'use client';

import React, { useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import {
  BarChart3,
  TrendingUp,
  Eye,
  Heart,
  MessageCircle,
  Share2,
  Users,
  Calendar,
  Sparkles,
} from 'lucide-react';

export default function AnalyticsPage() {
  const [dateRange, setDateRange] = useState('30D');

  const metrics = [
    { label: 'Total Impressions', value: "--", change: "--", icon: Eye, color: 'text-red-500' },
    { label: 'Total Reach', value: "--", change: "--", icon: Users, color: 'text-amber-400' },
    { label: 'Engagement Rate', value: "--", change: "--", icon: TrendingUp, color: 'text-emerald-400' },
    { label: 'Total Likes', value: "--", change: "--", icon: Heart, color: 'text-rose-400' },
    { label: 'Comments', value: "--", change: "--", icon: MessageCircle, color: 'text-amber-400' },
    { label: 'Shares / Retweets', value: "--", change: "--", icon: Share2, color: 'text-red-500' },
  ];

  const platformBreakdown = [
    { platform: 'INSTAGRAM', followers: '24.5K', views: '78.2K', engagement: '5.2%', posts: 14 },
    { platform: 'TIKTOK', followers: '52.1K', views: '64.5K', engagement: '6.8%', posts: 18 },
    { platform: 'YOUTUBE', followers: '18.9K', views: '28.4K', engagement: '4.1%', posts: 6 },
    { platform: 'LINKEDIN', followers: '8.4K', views: '14.2K', engagement: '3.6%', posts: 9 },
    { platform: 'FACEBOOK', followers: '12.8K', views: '9.8K', engagement: '2.4%', posts: 12 },
    { platform: 'X', followers: '15.6K', views: '11.5K', engagement: '3.1%', posts: 21 },
  ];

  return (
    <AppLayout title="Performance & Analytics">
      <div className="max-w-[1440px] w-full mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Cross-Platform Analytics
          </h1>
          <p className="text-sm md:text-base text-slate-500 mt-1.5">
            Aggregated audience growth, content engagement, and network metrics across all channels.
          </p>
        </div>

        {/* Date Filter */}
        <div className="flex items-center bg-slate-100 border border-slate-200 rounded-2xl p-1.5 text-sm font-bold shadow-xs">
          {['7D', '30D', '90D', 'YTD'].map((range) => (
            <button
              key={range}
              onClick={() => setDateRange(range)}
              className={`px-4 py-1.5 rounded-xl transition-all ${
                dateRange === range
                  ? 'bg-[#F16A21] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {range}
            </button>
          ))}
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-5 mb-10">
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <div key={m.label} className="p-5 md:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex flex-col justify-between min-h-[140px]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  {m.label}
                </span>
                <Icon className={`w-4 h-4 ${m.color === 'text-red-500' ? 'text-[#F16A21]' : m.color}`} />
              </div>
              <div>
                <p className="text-2xl md:text-3xl font-black text-slate-900 mt-2">{m.value}</p>
                <p className="text-xs font-bold text-emerald-600 mt-1 flex items-center gap-1">
                  <span>{m.change}</span>
                  <span className="text-slate-400 font-normal">vs last period</span>
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Platform Performance Table */}
      <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs mb-10">
        <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <BarChart3 className="w-5 h-5 text-[#F16A21]" />
            <h3 className="text-lg md:text-xl font-bold text-slate-900">Platform Performance Breakdown</h3>
          </div>
          <span className="text-xs font-bold text-amber-800 bg-amber-50 px-3 py-1 rounded-lg border border-amber-200">
            Real-Time API Sync Active
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-xs font-bold">
                <th className="pb-4">Channel</th>
                <th className="pb-4">Audience / Followers</th>
                <th className="pb-4">Total Views</th>
                <th className="pb-4">Engagement Rate</th>
                <th className="pb-4">Broadcasts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {platformBreakdown.map((item) => (
                <tr key={item.platform} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-4 flex items-center gap-3">
                    <PlatformIcon platform={item.platform} size={24} className="w-6 h-6 rounded-lg" />
                    <span className="font-bold text-slate-900 text-base">{item.platform}</span>
                  </td>
                  <td className="py-4 font-bold text-slate-800">{item.followers}</td>
                  <td className="py-4 font-bold text-slate-800">{item.views}</td>
                  <td className="py-4 font-black text-emerald-600">{item.engagement}</td>
                  <td className="py-4 text-slate-500 font-semibold">{item.posts} posts</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </div>
    </AppLayout>
  );
}

