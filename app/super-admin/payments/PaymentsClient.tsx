'use client';

import React, { useState } from 'react';
import { CheckCircle2, WalletCards } from 'lucide-react';

export function PaymentsClient({
  users,
  plans,
  initialPayments,
}: {
  users: any[];
  plans: any[];
  initialPayments: any[];
}) {
  const [payments, setPayments] = useState(initialPayments);
  const [userId, setUserId] = useState(users[0]?.id || '');
  const [planCode, setPlanCode] = useState('PRO');
  const [amount, setAmount] = useState(59);
  const [currency, setCurrency] = useState('USD');
  const [provider, setProvider] = useState('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [months, setMonths] = useState(1);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');

  const submitPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setSuccess('');

    const res = await fetch('/api/super-admin/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, planCode, amount, currency, provider, reference, months, notes }),
    });
    const data = await res.json();

    if (!res.ok) {
      alert(data.error || 'Failed to record payment.');
    } else {
      setSuccess('Payment recorded and subscription activated successfully.');
      const refreshed = await fetch('/api/super-admin/payments').then((r) => r.json());
      setPayments(refreshed.payments || []);
      setReference('');
      setNotes('');
    }

    setSaving(false);
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <p className="text-xs font-black uppercase tracking-wider text-[#F16A21]">Payments & Invoices</p>
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">Manual Payment Records</h2>
        <p className="text-sm text-slate-500 mt-1">Record offline payments and grant subscription access manually.</p>
      </div>

      <form onSubmit={submitPayment} className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-5">
        <div className="flex items-center gap-2 pb-4 border-b border-slate-100">
          <WalletCards className="w-5 h-5 text-[#F16A21]" />
          <h3 className="text-base font-bold text-slate-900">Record Offline Payment</h3>
        </div>

        {success && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{success}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label>
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">User</span>
            <select value={userId} onChange={(event) => setUserId(event.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]">
              {users.map((user) => (
                <option key={user.id} value={user.id}>{user.name} · {user.email}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Plan</span>
            <select value={planCode} onChange={(event) => setPlanCode(event.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]">
              {plans.filter((plan) => plan.code !== 'FREE').map((plan) => (
                <option key={plan.id} value={plan.code}>{plan.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Duration (Months)</span>
            <input type="number" min={1} value={months} onChange={(event) => setMonths(Number(event.target.value))} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]" />
          </label>
          <label>
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Amount</span>
            <input type="number" min={0} value={amount} onChange={(event) => setAmount(Number(event.target.value))} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]" />
          </label>
          <label>
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Currency</span>
            <input value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]" />
          </label>
          <label>
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Method</span>
            <select value={provider} onChange={(event) => setProvider(event.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]">
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="RAAST">Raast</option>
              <option value="CASH">Cash</option>
              <option value="SAFE_PAY">Safepay</option>
              <option value="STRIPE">Stripe</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
          <label>
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Reference / Tx ID</span>
            <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="e.g. TX123456" className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]" />
          </label>
          <label className="md:col-span-2">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Admin Notes</span>
            <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Internal notes" className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#F16A21]" />
          </label>
        </div>

        <div className="flex justify-end pt-2">
          <button disabled={saving || !userId} className="px-5 py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold shadow-lg shadow-orange-500/25 transition-all disabled:opacity-50">
            {saving ? 'Recording...' : 'Record Payment & Activate Plan'}
          </button>
        </div>
      </form>

      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 text-sm font-bold text-slate-900 bg-slate-50/50">{payments.length} payment record(s)</div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
              <tr>
                <th className="text-left px-5 py-3">Workspace</th>
                <th className="text-left px-5 py-3">Owner</th>
                <th className="text-left px-5 py-3">Plan</th>
                <th className="text-left px-5 py-3">Amount</th>
                <th className="text-left px-5 py-3">Method</th>
                <th className="text-left px-5 py-3">Reference</th>
                <th className="text-left px-5 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((payment) => {
                const owner = payment.workspace?.members?.[0]?.user;
                return (
                  <tr key={payment.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-5 py-4 text-slate-900 font-bold">{payment.workspace?.name}</td>
                    <td className="px-5 py-4 text-slate-700 font-medium">{owner ? `${owner.firstName} ${owner.lastName}` : 'No owner'}<p className="text-[11px] text-slate-400">{owner?.email}</p></td>
                    <td className="px-5 py-4 text-slate-800 font-bold">{payment.plan?.name || 'No plan'}</td>
                    <td className="px-5 py-4 text-slate-900 font-bold">{payment.currency} {payment.amount}</td>
                    <td className="px-5 py-4 text-slate-600 font-medium">{payment.provider}</td>
                    <td className="px-5 py-4 text-slate-500 font-mono">{payment.reference || 'None'}</td>
                    <td className="px-5 py-4 text-slate-500">{payment.paidAt ? new Date(payment.paidAt).toLocaleDateString() : 'Pending'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
