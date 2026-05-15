'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

interface Ad {
  id: string;
  kind: 'BUY' | 'SELL';
  pricePerUnit: string;
  fiatCurrency: string;
  minOrderFiat: string;
  maxOrderFiat: string;
  availableAmount: string;
  asset: { symbol: string; name: string; decimals: number };
  user: { username: string; displayName: string };
  paymentMethods: { paymentMethod: { code: string; displayName?: string } }[];
}

export default function MarketplacePage() {
  const { data: me, isLoading: meLoading } = useMe();
  const router = useRouter();
  const [kind, setKind] = useState<'BUY' | 'SELL'>('SELL');
  const [assetSymbol, setAssetSymbol] = useState<string>('');
  const [fiat, setFiat] = useState<string>('');
  const [ads, setAds] = useState<Ad[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!meLoading && me === null) router.replace('/login?next=/marketplace');
  }, [meLoading, me, router]);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ kind });
      if (assetSymbol) qs.set('assetSymbol', assetSymbol);
      if (fiat) qs.set('fiatCurrency', fiat);
      const res = await api.get<{ items: Ad[] }>(`/ads/marketplace?${qs.toString()}`);
      setAds(res.items ?? (res as any));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (me) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, kind]);

  if (meLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!me) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Marketplace</h1>
        <div className="flex items-center gap-2 text-sm">
          <ToggleBtn active={kind === 'SELL'} onClick={() => setKind('SELL')}>
            Buy crypto (sell ads)
          </ToggleBtn>
          <ToggleBtn active={kind === 'BUY'} onClick={() => setKind('BUY')}>
            Sell crypto (buy ads)
          </ToggleBtn>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-end">
        <FilterInput label="Asset symbol" value={assetSymbol} onChange={setAssetSymbol} placeholder="tETH" />
        <FilterInput label="Fiat" value={fiat} onChange={setFiat} placeholder="USD" />
        <button className="btn-primary text-xs" onClick={load}>
          Filter
        </button>
      </div>

      <div className="card overflow-x-auto">
        {loading ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : ads.length === 0 ? (
          <p className="text-muted-foreground text-sm">No ads match your filters.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground border-b border-border">
              <tr>
                <th className="py-2 px-2">Trader</th>
                <th className="px-2">Asset</th>
                <th className="px-2">Price</th>
                <th className="px-2">Limits</th>
                <th className="px-2">Methods</th>
                <th className="px-2">Available</th>
                <th className="px-2"></th>
              </tr>
            </thead>
            <tbody>
              {ads.map((ad) => (
                <tr key={ad.id} className="border-b border-border/40">
                  <td className="py-2 px-2">
                    <div>{ad.user.displayName}</div>
                    <div className="text-xs text-muted-foreground">@{ad.user.username}</div>
                  </td>
                  <td className="px-2">{ad.asset.symbol}</td>
                  <td className="px-2">
                    {ad.pricePerUnit} {ad.fiatCurrency}
                  </td>
                  <td className="px-2">
                    {ad.minOrderFiat} – {ad.maxOrderFiat} {ad.fiatCurrency}
                  </td>
                  <td className="px-2 text-xs">
                    {ad.paymentMethods
                      .map((pm) => pm.paymentMethod.displayName ?? pm.paymentMethod.code)
                      .join(', ')}
                  </td>
                  <td className="px-2">
                    {Number(ad.availableAmount).toFixed(6)} {ad.asset.symbol}
                  </td>
                  <td className="px-2 text-right">
                    <Link href={`/ads/${ad.id}`} className="btn-primary py-1 px-3 text-xs">
                      {kind === 'SELL' ? 'Buy' : 'Sell'}
                    </Link>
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

function ToggleBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-md border ${
        active ? 'border-primary text-foreground bg-primary/10' : 'border-border text-muted-foreground'
      }`}
    >
      {children}
    </button>
  );
}

function FilterInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="text-xs text-muted-foreground space-y-1">
      <div>{label}</div>
      <input
        className="input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}
