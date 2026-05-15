'use client';

import { useMe } from '@/lib/auth';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

const TABS = ['My Ads', 'My Orders', 'Balances', 'Transaction History'] as const;

export default function DashboardPage() {
  const { data: me, isLoading } = useMe();
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]>('My Ads');
  const [ads, setAds] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [balances, setBalances] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);

  useEffect(() => {
    if (!isLoading && me === null) router.replace('/login');
  }, [isLoading, me, router]);

  useEffect(() => {
    if (!me) return;
    Promise.all([
      api.get('/ads/mine').catch(() => []),
      api.get('/orders').catch(() => []),
      api.get('/wallet/balances').catch(() => []),
      api.get('/wallet/activity').catch(() => []),
    ]).then(([a, o, b, x]) => {
      setAds(a as any);
      setOrders(o as any);
      setBalances(b as any);
      setActivity(x as any);
    });
  }, [me?.id]);

  if (isLoading || !me) return <p className="text-muted-foreground">Loading...</p>;

  const kycBadge =
    me.kycStatus === 'APPROVED'
      ? 'badge-success'
      : me.kycStatus === 'PENDING'
        ? 'badge-warning'
        : me.kycStatus === 'REJECTED'
          ? 'badge-destructive'
          : 'badge';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Welcome, {me.displayName}</h1>
          <p className="text-muted-foreground text-sm">@{me.username}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className={kycBadge}>KYC: {me.kycStatus}</span>
          {me.kycStatus !== 'APPROVED' && (
            <Link href="/kyc" className="btn-primary py-1.5 text-xs">
              {me.kycStatus === 'NONE' ? 'Start KYC' : 'View KYC status'}
            </Link>
          )}
          <Link href="/ads/new" className="btn-secondary py-1.5 text-xs">
            Post ad
          </Link>
        </div>
      </div>

      <div className="border-b border-border">
        <nav className="flex gap-6 text-sm">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`pb-3 -mb-px border-b-2 transition-colors ${
                tab === t
                  ? 'border-primary text-foreground font-medium'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t}
            </button>
          ))}
        </nav>
      </div>

      <div className="card overflow-x-auto">
        {tab === 'My Ads' && <AdsTable ads={ads} />}
        {tab === 'My Orders' && <OrdersTable orders={orders} meId={me.id} />}
        {tab === 'Balances' && <BalancesTable balances={balances} />}
        {tab === 'Transaction History' && <ActivityTable activity={activity} />}
      </div>
    </div>
  );
}

function AdsTable({ ads }: { ads: any[] }) {
  if (ads.length === 0) {
    return (
      <div className="text-center py-10 space-y-3">
        <p className="text-muted-foreground">No ads yet.</p>
        <Link href="/ads/new" className="btn-secondary text-xs">Post your first ad</Link>
      </div>
    );
  }
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground border-b border-border">
        <tr><th className="px-2 py-2">Kind</th><th className="px-2">Asset</th><th className="px-2">Price</th><th className="px-2">Available</th><th className="px-2">Status</th></tr>
      </thead>
      <tbody>
        {ads.map((a) => (
          <tr key={a.id} className="border-b border-border/40">
            <td className="px-2 py-2">{a.kind}</td>
            <td className="px-2">{a.asset.symbol}</td>
            <td className="px-2">{a.pricePerUnit} {a.fiatCurrency}</td>
            <td className="px-2">{a.availableAmount}</td>
            <td className="px-2"><Link className="text-primary hover:underline" href={`/ads/${a.id}`}>{a.status}</Link></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function OrdersTable({ orders, meId }: { orders: any[]; meId: string }) {
  if (orders.length === 0) {
    return (
      <div className="text-center py-10 space-y-3">
        <p className="text-muted-foreground">No orders yet.</p>
        <Link href="/marketplace" className="btn-secondary text-xs">Browse marketplace</Link>
      </div>
    );
  }
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground border-b border-border">
        <tr><th className="px-2 py-2">Order</th><th className="px-2">Role</th><th className="px-2">Asset</th><th className="px-2">Amount</th><th className="px-2">Status</th></tr>
      </thead>
      <tbody>
        {orders.map((o) => (
          <tr key={o.id} className="border-b border-border/40">
            <td className="px-2 py-2"><Link className="text-primary hover:underline" href={`/orders/${o.id}`}>{o.id.slice(0,8)}</Link></td>
            <td className="px-2">{o.buyerId === meId ? 'Buyer' : 'Seller'}</td>
            <td className="px-2">{o.asset.symbol}</td>
            <td className="px-2">{o.fiatAmount} {o.fiatCurrency}</td>
            <td className="px-2"><span className="badge">{o.status}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function BalancesTable({ balances }: { balances: any[] }) {
  if (balances.length === 0) {
    return <p className="text-muted-foreground text-sm">No balances yet. Deposit on the wallet page.</p>;
  }
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground border-b border-border">
        <tr><th className="px-2 py-2">Asset</th><th className="px-2">Kind</th><th className="px-2">Balance</th></tr>
      </thead>
      <tbody>
        {balances.map((b: any) => (
          <tr key={b.accountId} className="border-b border-border/40">
            <td className="px-2 py-2">{b.asset}</td>
            <td className="px-2">{b.kind}</td>
            <td className="px-2">{b.balance}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ActivityTable({ activity }: { activity: any[] }) {
  if (activity.length === 0) return <p className="text-muted-foreground text-sm">No transactions yet.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground border-b border-border">
        <tr><th className="px-2 py-2">Time</th><th className="px-2">Kind</th><th className="px-2">Direction</th><th className="px-2">Asset</th><th className="px-2">Amount</th><th className="px-2">Status</th></tr>
      </thead>
      <tbody>
        {activity.map((a: any) => (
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
  );
}
