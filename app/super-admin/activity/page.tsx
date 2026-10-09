import prisma from '@/lib/prisma';
import { History } from 'lucide-react';

export default async function SuperAdminActivityPage() {
  const activity = await prisma.activityLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6 pb-12">
      <div>
        <p className="text-xs font-black uppercase tracking-wider text-[#F16A21]">Audit Logs</p>
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">Activity Log</h2>
        <p className="text-sm text-slate-500 mt-1">Plan, payment, access, suspension, usage, publishing, and system events.</p>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2 text-sm font-bold text-slate-900 bg-slate-50/50">
          <History className="w-4 h-4 text-[#F16A21]" />
          <span>{activity.length} latest event(s)</span>
        </div>
        <div className="divide-y divide-slate-100">
          {activity.map((item) => (
            <div key={item.id} className="px-5 py-4 hover:bg-slate-50/50 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-black uppercase tracking-wider text-[#F16A21]">{item.action.replaceAll('_', ' ')}</p>
                <p className="text-xs text-slate-400">{item.createdAt.toLocaleString()}</p>
              </div>
              <p className="text-sm text-slate-800 font-medium mt-1.5">{item.details || 'No details recorded.'}</p>
              {(item.actorUserId || item.targetUserId || item.workspaceId) && (
                <p className="text-xs text-slate-500 mt-2">
                  Actor: {item.actorUserId || 'system'} · Target: {item.targetUserId || 'none'} · Workspace: {item.workspaceId || 'global'}
                </p>
              )}
              {item.metadata && (
                <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 font-mono">
                  {item.metadata}
                </pre>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
