'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

export default function AdminWithdrawalsPage() {
  const { data: me } = useMe();
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const list = await api.get('/admin/withdrawals/pending');
    setItems(list as any);
  }
  useEffect(() => {
    if (me?.role === 'ADMIN') load();
  }, [me?.role]);

  async function review(id: string, decision: 'APPROVE' | 'REJECT') {
    setError(null);
    try {
      await api.post(`/admin/withdrawals/${id}/review`, { decision });
      await load();
    } catch (e: any) {
      setError(e?.message ?? 'Failed');
    }
  }

  if (!me) return <p className="text-muted-foreground">Login required.</p>;
  if (me.role !== 'ADMIN') return <p className="text-destructive">Admins only.</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Pending withdrawals</h1>
      {error && <p className="text-destructive text-sm">{error}</p>}
      <div className="card overflow-x-auto">
        {items.length === 0 ? (
          <p className="text-muted-foreground text-sm">No pending withdrawals.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground border-b border-border">
              <tr>
                <th className="px-2 py-2">ID</th>
                <th className="px-2">User</th>
                <th className="px-2">Asset</th>
                <th className="px-2">Amount</th>
                <th className="px-2">Destination</th>
                <th className="px-2">Created</th>
                <th className="px-2"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((w) => (
                <tr key={w.id} className="border-b border-border/40">
                  <td className="px-2 py-2 text-xs">{w.id.slice(0, 8)}</td>
                  <td className="px-2">@{w.user?.username ?? '—'}</td>
                  <td className="px-2">{w.asset?.symbol ?? '—'}</td>
                  <td className="px-2">{w.amount}</td>
                  <td className="px-2 text-xs">{w.toAddress}</td>
                  <td className="px-2 text-xs">{new Date(w.createdAt).toLocaleString()}</td>
                  <td className="px-2 space-x-2">
                    <button className="btn-primary py-1 px-2 text-xs" onClick={() => review(w.id, 'APPROVE')}>
                      Approve
                    </button>
                    <button className="btn-destructive py-1 px-2 text-xs" onClick={() => review(w.id, 'REJECT')}>
                      Reject
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
