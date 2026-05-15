'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

export default function AdminLedgerPage() {
  const { data: me } = useMe();
  const [tab, setTab] = useState<'transactions' | 'activity' | 'orphans'>('transactions');
  const [rows, setRows] = useState<any[]>([]);

  useEffect(() => {
    if (me?.role !== 'ADMIN') return;
    const path =
      tab === 'transactions' ? '/admin/ledger/transactions' :
      tab === 'activity' ? '/admin/ledger/wallet-activity' :
      '/admin/ledger/orphans';
    api.get(path).then(setRows as any);
  }, [me?.role, tab]);

  if (!me) return <p className="text-muted-foreground">Login required.</p>;
  if (me.role !== 'ADMIN') return <p className="text-destructive">Admins only.</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Ledger explorer</h1>
      <div className="flex gap-2 text-sm">
        {(['transactions', 'activity', 'orphans'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 rounded-md border ${tab === t ? 'border-primary bg-primary/10' : 'border-border'}`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="card overflow-x-auto">
        {tab === 'transactions' && (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground border-b border-border">
              <tr>
                <th className="px-2 py-2">ID</th>
                <th className="px-2">Kind</th>
                <th className="px-2">Idempotency key</th>
                <th className="px-2">Entries</th>
                <th className="px-2">Time</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((tx: any) => (
                <tr key={tx.id} className="border-b border-border/40 align-top">
                  <td className="px-2 py-2 text-xs">{tx.id.slice(0, 8)}</td>
                  <td className="px-2">{tx.kind}</td>
                  <td className="px-2 text-xs max-w-md truncate">{tx.idempotencyKey}</td>
                  <td className="px-2 text-xs">
                    {tx.entries.map((e: any) => (
                      <div key={e.id}>
                        {e.amount} {e.account.asset.symbol} · {e.account.accountKind}
                        {e.account.ownerUserId ? ` (user ${e.account.ownerUserId.slice(0,6)})` : ` (${e.account.ownerKind})`}
                      </div>
                    ))}
                  </td>
                  <td className="px-2 text-xs">{new Date(tx.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'activity' && (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground border-b border-border">
              <tr><th className="px-2 py-2">Kind</th><th className="px-2">Direction</th><th className="px-2">Status</th><th className="px-2">Amount</th><th className="px-2">User</th><th className="px-2">Time</th></tr>
            </thead>
            <tbody>
              {rows.map((a: any) => (
                <tr key={a.id} className="border-b border-border/40">
                  <td className="px-2 py-2">{a.kind}</td>
                  <td className="px-2">{a.direction}</td>
                  <td className="px-2"><span className="badge">{a.status}</span></td>
                  <td className="px-2">{a.amount}</td>
                  <td className="px-2 text-xs">{a.userId?.slice(0,8) ?? '—'}</td>
                  <td className="px-2 text-xs">{new Date(a.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'orphans' && (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground border-b border-border">
              <tr><th className="px-2 py-2">Tx hash</th><th className="px-2">Asset</th><th className="px-2">From</th><th className="px-2">Amount</th><th className="px-2">Detected</th></tr>
            </thead>
            <tbody>
              {rows.map((o: any) => (
                <tr key={o.id} className="border-b border-border/40">
                  <td className="px-2 py-2 text-xs">{o.txHash}</td>
                  <td className="px-2">{o.assetId.slice(0,6)}</td>
                  <td className="px-2 text-xs">{o.fromAddress}</td>
                  <td className="px-2">{o.amount}</td>
                  <td className="px-2 text-xs">{new Date(o.detectedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {rows.length === 0 && <p className="text-muted-foreground text-sm">No records.</p>}
      </div>
    </div>
  );
}
