'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import { PlatformIcon } from '@/components/ui/PlatformIcons';
import { AlertCircle, Check, Loader2 } from 'lucide-react';

type MetaPlatform = 'FACEBOOK' | 'INSTAGRAM';

interface SelectableMetaAccount {
  id: string;
  platform: MetaPlatform;
  platformAccountId: string;
  name: string;
  username: string;
  profileImageUrl?: string;
  linkedFacebookPageId?: string;
  alreadyConnected: boolean;
}

interface SelectionResponse {
  accounts: SelectableMetaAccount[];
  expiresAt: string;
}

function getTokenFromLocation() {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('token') || '';
}

function platformHeading(platform: MetaPlatform) {
  return platform === 'FACEBOOK' ? 'Facebook' : 'Instagram';
}

export default function MetaAccountSelectionPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [accounts, setAccounts] = useState<SelectableMetaAccount[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const selectionToken = getTokenFromLocation();
    setToken(selectionToken);

    async function loadSelection() {
      if (!selectionToken) {
        setError('Meta account selection was not found.');
        setLoading(false);
        return;
      }

      try {
        const res = await fetch(`/api/oauth/meta/selection?token=${encodeURIComponent(selectionToken)}`);
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || 'Meta account selection expired.');
        }

        const selection = data as SelectionResponse;
        setAccounts(selection.accounts || []);
      } catch (err: any) {
        setError(err.message || 'Unable to load Meta account selection.');
      } finally {
        setLoading(false);
      }
    }

    loadSelection();
  }, []);

  const groupedAccounts = useMemo(
    () => ({
      FACEBOOK: accounts.filter((account) => account.platform === 'FACEBOOK'),
      INSTAGRAM: accounts.filter((account) => account.platform === 'INSTAGRAM'),
    }),
    [accounts]
  );
  const selectableCount = accounts.filter((account) => !account.alreadyConnected).length;

  const toggleAccount = (account: SelectableMetaAccount) => {
    if (account.alreadyConnected) return;
    setSelectedIds((current) =>
      current.includes(account.id)
        ? current.filter((id) => id !== account.id)
        : [...current, account.id]
    );
  };

  const connectSelectedAccounts = async () => {
    if (selectedIds.length === 0) {
      setError('Choose at least one account to connect.');
      return;
    }

    try {
      setSaving(true);
      setError('');

      const res = await fetch('/api/oauth/meta/selection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, accountIds: selectedIds }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to connect selected Meta accounts.');
      }

      if (typeof window !== 'undefined' && window.opener && !window.opener.closed) {
        try {
          window.opener.postMessage({ type: 'SOCIAL_ACCOUNT_CONNECTED' }, window.location.origin);
          window.close();
          return;
        } catch {
          // Fall through to router navigation
        }
      }

      router.push('/accounts?meta_connected=1');
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to connect selected Meta accounts.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppLayout title="Connected Social Channels">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#F16A21]">Meta OAuth</p>
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight mt-1">
            Choose accounts to connect
          </h1>
          <p className="text-sm md:text-base text-slate-600 mt-2">
            Select the Facebook Pages and linked Instagram Professional accounts you want to add to this workspace.
          </p>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-bold text-rose-800 flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-3xl bg-white border border-slate-200 p-10 flex items-center justify-center gap-3 text-slate-600 shadow-xs">
            <Loader2 className="w-5 h-5 animate-spin text-[#F16A21]" />
            <span className="text-sm font-bold">Loading Meta accounts...</span>
          </div>
        ) : accounts.length === 0 ? (
          <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center shadow-xs">
            <p className="text-sm font-bold text-slate-800">No eligible Meta accounts were returned.</p>
            <button
              onClick={() => router.push('/accounts')}
              className="mt-5 px-5 py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-sm font-bold shadow-xs"
            >
              Back to Accounts
            </button>
          </div>
        ) : (
          <div className="rounded-3xl bg-white border border-slate-200 p-6 md:p-8 shadow-xs">
            <div className="space-y-8">
              {(['FACEBOOK', 'INSTAGRAM'] as MetaPlatform[]).map((platform) => (
                <section key={platform}>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-3">
                    {platformHeading(platform)}
                  </h2>
                  {groupedAccounts[platform].length === 0 ? (
                    <p className="text-sm text-slate-600">No {platformHeading(platform)} accounts found.</p>
                  ) : (
                    <div className="space-y-3">
                      {groupedAccounts[platform].map((account) => {
                        const selected = selectedIds.includes(account.id);

                        return (
                          <button
                            key={account.id}
                            type="button"
                            onClick={() => toggleAccount(account)}
                            disabled={account.alreadyConnected}
                            className={`w-full flex items-center justify-between gap-4 rounded-2xl border px-4 py-3.5 text-left transition-all ${
                              selected
                                ? 'bg-[#FFF4EE] border-orange-300 shadow-xs'
                                : account.alreadyConnected
                                ? 'bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed'
                                : 'bg-slate-50/70 border-slate-200 hover:border-orange-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-200 shrink-0 border border-slate-300">
                                {account.profileImageUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={account.profileImageUrl} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <PlatformIcon platform={account.platform} size={24} className="w-6 h-6 rounded-lg" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 truncate">{account.name}</p>
                                <p className="text-xs text-slate-600 truncate">
                                  {account.platform === 'INSTAGRAM' ? `@${account.username}` : account.username}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              {account.alreadyConnected && (
                                <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                                  Already connected
                                </span>
                              )}
                              <span
                                className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                                  selected
                                    ? 'bg-[#F16A21] border-[#F16A21] text-white'
                                    : 'bg-white border-slate-300'
                                }`}
                              >
                                {selected && <Check className="w-3.5 h-3.5" />}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-8 pt-6 border-t border-slate-100">
              <p className="text-xs text-slate-600 font-medium">
                {selectableCount} available account{selectableCount === 1 ? '' : 's'}
              </p>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => router.push('/accounts')}
                  className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold shadow-xs transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={connectSelectedAccounts}
                  disabled={saving || selectedIds.length === 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold shadow-md shadow-orange-500/20 disabled:opacity-50 transition-all"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Connect Selected</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}

