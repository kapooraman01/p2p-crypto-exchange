'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import Link from 'next/link';

export default function AdminDisputesPage() {
  const { data: me } = useMe();
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    const list = await api.get('/admin/disputes?resolution=UNRESOLVED');
    setItems(list as any);
  }
  useEffect(() => {
    if (me?.role === 'ADMIN') load();
  }, [me?.role]);

  async function resolve(id: string, resolution: 'RELEASED_TO_BUYER' | 'REFUNDED_TO_SELLER') {
    if (!confirm(`Force ${resolution}?`)) return;
    setBusyId(id);
    setError(null);
    try {
      await api.post(`/admin/disputes/${id}/resolve`, { resolution });
      await load();
    } catch (e: any) {
      setError(e?.message ?? 'Failed');
    } finally {
      setBusyId(null);
    }
  }

  if (!me) return <p className="text-muted-foreground">Login required.</p>;
  if (me.role !== 'ADMIN') return <p className="text-destructive">Admins only.</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Open disputes</h1>
      {error && <p className="text-destructive text-sm">{error}</p>}
      <div className="card overflow-x-auto">
        {items.length === 0 ? (
          <p className="text-muted-foreground text-sm">No open disputes.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground border-b border-border">
              <tr>
                <th className="px-2 py-2">Order</th>
                <th className="px-2">Buyer</th>
                <th className="px-2">Seller</th>
                <th className="px-2">Asset</th>
                <th className="px-2">Reason</th>
                <th className="px-2">Opened</th>
                <th className="px-2"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id} className="border-b border-border/40">
                  <td className="px-2 py-2">
                    <Link className="text-primary hover:underline" href={`/orders/${d.orderId}`}>
                      {d.orderId.slice(0, 8)}
                    </Link>
                  </td>
                  <td className="px-2">@{d.order.buyer.username}</td>
                  <td className="px-2">@{d.order.seller.username}</td>
                  <td className="px-2">{d.order.asset.symbol}</td>
                  <td className="px-2 max-w-md truncate" title={d.reason}>{d.reason}</td>
                  <td className="px-2 text-xs">{new Date(d.createdAt).toLocaleString()}</td>
                  <td className="px-2 space-x-2">
                    <button
                      className="btn-primary py-1 px-2 text-xs"
                      disabled={busyId === d.id}
                      onClick={() => resolve(d.id, 'RELEASED_TO_BUYER')}
                    >
                      Release to buyer
                    </button>
                    <button
                      className="btn-destructive py-1 px-2 text-xs"
                      disabled={busyId === d.id}
                      onClick={() => resolve(d.id, 'REFUNDED_TO_SELLER')}
                    >
                      Refund seller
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
