'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

export default function AdDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data: me } = useMe();
  const [ad, setAd] = useState<any>(null);
  const [fiatAmount, setFiatAmount] = useState('');
  const [pmId, setPmId] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get(`/ads/${params.id}`).then((d: any) => {
      setAd(d);
      if (d.paymentMethods?.[0]) setPmId(d.paymentMethods[0].paymentMethodId);
    });
  }, [params.id]);

  if (!ad) return <p className="text-muted-foreground">Loading…</p>;

  const isOwner = me?.id === ad.userId;

  async function createOrder() {
    setError(null);
    setBusy(true);
    try {
      const order = await api.post<{ id: string }>('/orders', {
        adId: ad.id,
        fiatAmount,
        paymentMethodId: pmId,
      });
      router.push(`/orders/${order.id}`);
    } catch (e: any) {
      setError(e?.message ?? 'Could not place order');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">
          {ad.kind === 'SELL' ? 'Sell ad' : 'Buy ad'} · {ad.asset.symbol}
        </h1>
        <span className="badge">{ad.status}</span>
      </div>

      <div className="card grid grid-cols-2 gap-4 text-sm">
        <Detail label="Trader">@{ad.user.username}</Detail>
        <Detail label="Asset">{ad.asset.symbol} ({ad.asset.name})</Detail>
        <Detail label="Price">{ad.pricePerUnit} {ad.fiatCurrency}</Detail>
        <Detail label="Available">{Number(ad.availableAmount).toFixed(6)} {ad.asset.symbol}</Detail>
        <Detail label="Min order">{ad.minOrderFiat} {ad.fiatCurrency}</Detail>
        <Detail label="Max order">{ad.maxOrderFiat} {ad.fiatCurrency}</Detail>
        <Detail label="Payment methods">
          {ad.paymentMethods
            .map((pm: any) => pm.paymentMethod.displayName ?? pm.paymentMethod.code)
            .join(', ') || 'None'}
        </Detail>
        {ad.terms && <Detail label="Terms"><span className="whitespace-pre-wrap">{ad.terms}</span></Detail>}
      </div>

      {!isOwner && ad.status === 'ACTIVE' && (
        <div className="card space-y-3">
          <h2 className="font-medium">
            {ad.kind === 'SELL' ? `Buy ${ad.asset.symbol} from @${ad.user.username}` : `Sell ${ad.asset.symbol} to @${ad.user.username}`}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-sm">
              <div className="label">Fiat amount ({ad.fiatCurrency})</div>
              <input className="input" value={fiatAmount} onChange={(e) => setFiatAmount(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm">
              <div className="label">Payment method</div>
              <select className="input" value={pmId} onChange={(e) => setPmId(e.target.value)}>
                {ad.paymentMethods.map((pm: any) => (
                  <option key={pm.paymentMethodId} value={pm.paymentMethodId}>
                    {pm.paymentMethod.displayName ?? pm.paymentMethod.code}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error && <p className="text-destructive text-sm">{error}</p>}
          <div className="text-right">
            <button className="btn-primary" disabled={busy || !fiatAmount} onClick={createOrder}>
              {busy ? 'Placing…' : 'Place order'}
            </button>
          </div>
        </div>
      )}

      {isOwner && (
        <div className="card flex items-center justify-between">
          <p className="text-sm text-muted-foreground">This is your ad.</p>
          {ad.status === 'ACTIVE' && (
            <button
              className="btn-destructive text-xs"
              onClick={async () => {
                if (!confirm('Close this ad and refund remaining escrow?')) return;
                try {
                  await api.post(`/ads/${ad.id}/close`);
                  const fresh = await api.get(`/ads/${ad.id}`);
                  setAd(fresh);
                } catch (e: any) {
                  setError(e?.message ?? 'Could not close ad');
                }
              }}
            >
              Close ad
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium">{children}</div>
    </div>
  );
}
