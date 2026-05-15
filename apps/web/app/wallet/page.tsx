'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

interface RawBalance {
  accountId: string;
  asset: string;
  kind: 'AVAILABLE' | 'ESCROW' | string;
  balance: string;
}

interface BalanceRow {
  symbol: string;
  available: string;
  escrow: string;
  pending: string;
}

export default function WalletPage() {
  const { data: me } = useMe();
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [deposits, setDeposits] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Deposit form
  const [depAsset, setDepAsset] = useState('');
  const [fromAddr, setFromAddr] = useState('');
  const [txHash, setTxHash] = useState('');
  const [simAmount, setSimAmount] = useState('');

  // Withdrawal form
  const [wAsset, setWAsset] = useState('');
  const [wTo, setWTo] = useState('');
  const [wAmount, setWAmount] = useState('');
  const [wTotp, setWTotp] = useState('');

  async function loadAll() {
    if (!me) return;
    const [b, a, d, w, ax] = await Promise.all([
      api.get<RawBalance[]>('/wallet/balances'),
      api.get('/wallet/activity'),
      api.get('/wallet/deposits'),
      api.get('/wallet/withdrawals'),
      api.get('/reference/assets'),
    ]);
    const byAsset = new Map<string, BalanceRow>();
    for (const r of b) {
      const row =
        byAsset.get(r.asset) ?? { symbol: r.asset, available: '0', escrow: '0', pending: '0' };
      if (r.kind === 'AVAILABLE') row.available = r.balance;
      else if (r.kind === 'ESCROW') row.escrow = r.balance;
      else if (r.kind === 'WITHDRAWAL_PENDING') row.pending = r.balance;
      byAsset.set(r.asset, row);
    }
    setBalances([...byAsset.values()]);
    setActivity(a as any);
    setDeposits(d as any);
    setWithdrawals(w as any);
    setAssets(ax as any);
    if (!depAsset && (ax as any[]).length) setDepAsset((ax as any[])[0].symbol);
    if (!wAsset && (ax as any[]).length) setWAsset((ax as any[])[0].symbol);
  }
  useEffect(() => {
    loadAll();
  }, [me?.id]);

  if (!me) return <p className="text-muted-foreground">Login required.</p>;

  async function call(fn: () => Promise<any>) {
    setError(null);
    try {
      await fn();
      await loadAll();
    } catch (e: any) {
      setError(e?.message ?? 'Failed');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Wallet</h1>

      <div className="card">
        <h2 className="font-medium mb-3">Balances</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground border-b border-border">
            <tr>
              <th className="py-2 px-2">Asset</th>
              <th className="px-2">Available</th>
              <th className="px-2">In escrow</th>
              <th className="px-2">Withdrawal pending</th>
            </tr>
          </thead>
          <tbody>
            {balances.length === 0 && (
              <tr>
                <td colSpan={4} className="text-muted-foreground text-sm py-3 px-2">
                  No balances yet. Deposit to get started.
                </td>
              </tr>
            )}
            {balances.map((b) => (
              <tr key={b.symbol} className="border-b border-border/40">
                <td className="px-2 py-2">{b.symbol}</td>
                <td className="px-2">{b.available}</td>
                <td className="px-2">{b.escrow}</td>
                <td className="px-2">{b.pending}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="card space-y-3">
          <h2 className="font-medium">Deposit (testnet, mocked)</h2>
          <Select value={depAsset} onChange={setDepAsset} options={assets.map((a) => a.symbol)} />
          <input
            className="input"
            placeholder="Your from-address (e.g. 0xabc...)"
            value={fromAddr}
            onChange={(e) => setFromAddr(e.target.value)}
          />
          <button
            className="btn-secondary text-xs"
            onClick={() =>
              call(() => api.post('/wallet/deposits/register-from-address', { assetSymbol: depAsset, fromAddress: fromAddr }))
            }
          >
            Register from-address
          </button>

          <input
            className="input"
            placeholder="Tx hash (0x… 64 hex)"
            value={txHash}
            onChange={(e) => setTxHash(e.target.value)}
          />
          <button
            className="btn-secondary text-xs"
            onClick={() => call(() => api.post('/wallet/deposits/submit', { assetSymbol: depAsset, txHash }))}
          >
            Submit Tx
          </button>

          <div className="border-t pt-3 border-border">
            <p className="text-xs text-muted-foreground mb-2">Dev only — simulate inbound deposit</p>
            <input
              className="input"
              placeholder="Amount"
              value={simAmount}
              onChange={(e) => setSimAmount(e.target.value)}
            />
            <button
              className="btn-primary text-xs mt-2"
              onClick={() => call(() => api.post('/wallet/deposits/simulate', { assetSymbol: depAsset, amount: simAmount }))}
            >
              Simulate deposit
            </button>
          </div>
        </div>

        <div className="card space-y-3">
          <h2 className="font-medium">Withdraw</h2>
          <Select value={wAsset} onChange={setWAsset} options={assets.map((a) => a.symbol)} />
          <input
            className="input"
            placeholder="Destination address"
            value={wTo}
            onChange={(e) => setWTo(e.target.value)}
          />
          <input
            className="input"
            placeholder="Amount"
            value={wAmount}
            onChange={(e) => setWAmount(e.target.value)}
          />
          <input
            className="input"
            placeholder="6-digit TOTP"
            value={wTotp}
            onChange={(e) => setWTotp(e.target.value)}
          />
          <button
            className="btn-primary text-xs"
            onClick={() =>
              call(() =>
                api.post('/wallet/withdrawals', {
                  assetSymbol: wAsset,
                  toAddress: wTo,
                  amount: wAmount,
                  totpCode: wTotp,
                }),
              )
            }
          >
            Request withdrawal
          </button>
          <p className="text-xs text-muted-foreground">
            Withdrawals require an enrolled TOTP and admin approval.
          </p>
        </div>
      </div>

      {error && <p className="text-destructive text-sm">{error}</p>}

      <div className="grid md:grid-cols-2 gap-4">
        <div className="card">
          <h2 className="font-medium mb-3">Deposit history</h2>
          <TableSimple rows={deposits.map((d) => ({ id: d.id, status: d.status, amount: d.amount, ts: d.createdAt }))} />
        </div>
        <div className="card">
          <h2 className="font-medium mb-3">Withdrawal history</h2>
          <TableSimple rows={withdrawals.map((d) => ({ id: d.id, status: d.status, amount: d.amount, ts: d.createdAt }))} />
        </div>
      </div>

      <div className="card">
        <h2 className="font-medium mb-3">Activity</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground border-b border-border">
            <tr><th className="px-2 py-2">Time</th><th className="px-2">Kind</th><th className="px-2">Direction</th><th className="px-2">Asset</th><th className="px-2">Amount</th><th className="px-2">Status</th></tr>
          </thead>
          <tbody>
            {activity.map((a) => (
              <tr key={a.id} className="border-b border-border/40">
                <td className="px-2 py-2 text-xs">{new Date(a.createdAt).toLocaleString()}</td>
                <td className="px-2">{a.kind}</td>
                <td className="px-2">{a.direction}</td>
                <td className="px-2">{a.asset}</td>
                <td className="px-2">{a.amount}</td>
                <td className="px-2"><span className="badge">{a.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o} value={o}>{o}</option>
      ))}
    </select>
  );
}

function TableSimple({ rows }: { rows: any[] }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground border-b border-border">
        <tr><th className="px-2 py-2">ID</th><th className="px-2">Status</th><th className="px-2">Amount</th><th className="px-2">Time</th></tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={4} className="text-muted-foreground text-sm py-3 px-2">No records.</td>
          </tr>
        )}
        {rows.map((r) => (
          <tr key={r.id} className="border-b border-border/40">
            <td className="px-2 py-2 text-xs">{r.id.slice(0, 8)}</td>
            <td className="px-2"><span className="badge">{r.status}</span></td>
            <td className="px-2">{r.amount}</td>
            <td className="px-2 text-xs">{new Date(r.ts).toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
