import Link from 'next/link';
import { getAdminUserRows } from '@/lib/admin-data';
import { Shield, ChevronRight, UserPlus } from 'lucide-react';

export default async function SuperAdminUsersPage() {
  const users = await getAdminUserRows();

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-[#F16A21]">User Directory</p>
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight mt-1">Users</h1>
          <p className="text-slate-500 mt-1 text-sm">
            Manage system users, workspaces, plan tiers, and account states.
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[800px]">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                <th className="px-6 py-4">User</th>
                <th className="px-6 py-4">Workspace</th>
                <th className="px-6 py-4">Plan</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {users.map((user) => (
                <tr key={user.id} className="hover:bg-slate-50/60 transition-colors group">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#F16A21] flex items-center justify-center font-bold border border-orange-200">
                        {user.firstName[0]}{user.lastName[0]}
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          {user.name}
                          {user.systemRole === 'SUPER_ADMIN' && (
                            <Shield className="w-3.5 h-3.5 text-amber-500" />
                          )}
                        </div>
                        <div className="text-xs text-slate-500">{user.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {user.workspace ? (
                      <div>
                        <div className="text-sm font-bold text-slate-800">{user.workspace.name}</div>
                        <div className="text-xs text-slate-400 font-mono">{user.workspace.slug}</div>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400 font-semibold">No Workspace</span>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="text-sm font-black text-[#F16A21]">{user.currentPlan}</div>
                    <div className="text-[10px] text-slate-400 font-bold uppercase">{user.subscriptionStatus}</div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${
                      user.status === 'ACTIVE'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : user.status === 'SUSPENDED'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}>
                      {user.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right">
                    <Link
                      href={`/super-admin/users/${user.id}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#F16A21] hover:text-[#D95610] bg-orange-50 border border-orange-200 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      <span>Manage</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-slate-400 font-medium text-sm">
                    No users found in database.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
