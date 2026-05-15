'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

export default function OrdersListPage() {
  const { data: me } = useMe();
  const [orders, setOrders] = useState<any[]>([]);

  useEffect(() => {
    if (!me) return;
    api.get('/orders').then(setOrders);
  }, [me]);

  if (!me) return <p className="text-muted-foreground">Login required.</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">My orders</h1>
      <div className="card overflow-x-auto">
        {orders.length === 0 ? (
          <p className="text-muted-foreground text-sm">No orders yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground border-b border-border">
              <tr>
                <th className="px-2 py-2">Order</th>
                <th className="px-2">Role</th>
                <th className="px-2">Asset</th>
                <th className="px-2">Crypto</th>
                <th className="px-2">Fiat</th>
                <th className="px-2">Status</th>
                <th className="px-2">Expires</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-b border-border/40">
                  <td className="px-2 py-2">
                    <Link className="text-primary hover:underline" href={`/orders/${o.id}`}>{o.id.slice(0, 8)}</Link>
                  </td>
                  <td className="px-2">{o.buyerId === me.id ? 'Buyer' : 'Seller'}</td>
                  <td className="px-2">{o.asset.symbol}</td>
                  <td className="px-2">{Number(o.cryptoAmount).toFixed(6)}</td>
                  <td className="px-2">
                    {o.fiatAmount} {o.fiatCurrency}
                  </td>
                  <td className="px-2"><span className="badge">{o.status}</span></td>
                  <td className="px-2">{o.expiresAt ? new Date(o.expiresAt).toLocaleTimeString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
