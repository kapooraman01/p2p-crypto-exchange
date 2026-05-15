'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

const LIMIT = 10;

interface Asset {
  id: string;
  symbol: string;
  name: string;
  decimals: number;
}
interface Fiat {
  code: string;
  name: string;
}
interface Ad {
  id: string;
  kind: 'BUY' | 'SELL';
  pricePerUnit: string;
  fiatCurrency: string;
  minOrderFiat: string;
  maxOrderFiat: string;
  availableAmount: string;
  createdAt: string;
  asset: { symbol: string; name: string; decimals: number };
  user: { username: string; displayName: string };
  paymentMethods: { paymentMethod: { code: string; displayName?: string } }[];
}

export default function MarketplacePage() {
  const { data: me, isLoading: meLoading } = useMe();
  const router = useRouter();

  const [kind, setKind] = useState<'BUY' | 'SELL'>('SELL');

  const [assets, setAssets] = useState<Asset[]>([]);
  const [fiats, setFiats] = useState<Fiat[]>([]);

  const [draftAsset, setDraftAsset] = useState<string>('');
  const [draftFiat, setDraftFiat] = useState<string>('');
  const [appliedAsset, setAppliedAsset] = useState<string>('');
  const [appliedFiat, setAppliedFiat] = useState<string>('');

  const [offset, setOffset] = useState(0);
  const [ads, setAds] = useState<Ad[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!meLoading && me === null) router.replace('/login?next=/marketplace');
  }, [meLoading, me, router]);

  useEffect(() => {
    if (!me) return;
    Promise.all([
      api.get<Asset[]>('/reference/assets'),
      api.get<Fiat[]>('/reference/fiat-currencies'),
    ])
      .then(([a, f]) => {
        setAssets(a);
        setFiats(f);
      })
      .catch(() => {
        /* non-fatal; dropdowns just stay empty until next mount */
      });
  }, [me?.id]);

  async function load(o = offset) {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        kind,
        limit: String(LIMIT),
        offset: String(o),
      });
      if (appliedAsset) qs.set('assetSymbol', appliedAsset);
      if (appliedFiat) qs.set('fiatCurrency', appliedFiat);
      const res = await api.get<any>(`/ads/marketplace?${qs.toString()}`);
      const items: Ad[] = Array.isArray(res) ? res : (res.items ?? []);
      setAds(items);
    } finally {
      setLoading(false);
    }
  }

  // Reload on kind change or initial mount: reset paging.
  useEffect(() => {
    if (!me) return;
    setOffset(0);
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, kind, appliedAsset, appliedFiat]);

  function applyFilter() {
    setAppliedAsset(draftAsset);
    setAppliedFiat(draftFiat);
    setOffset(0);
    // The effect above triggers load() when applied* changes.
  }

  function resetFilter() {
    setDraftAsset('');
    setDraftFiat('');
    setAppliedAsset('');
    setAppliedFiat('');
    setOffset(0);
  }

  function goPrev() {
    if (offset === 0) return;
    const next = Math.max(0, offset - LIMIT);
    setOffset(next);
    load(next);
  }

  function goNext() {
    if (ads.length < LIMIT) return;
    const next = offset + LIMIT;
    setOffset(next);
    load(next);
  }

  if (meLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!me) return null;

  const hasFilter = appliedAsset !== '' || appliedFiat !== '';
  const page = Math.floor(offset / LIMIT) + 1;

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

      <div className="card space-y-3">
        <div className="flex flex-wrap gap-3 items-end">
          <FilterSelect
            label="Asset"
            value={draftAsset}
            onChange={setDraftAsset}
            placeholder="All assets"
          >
            {assets.map((a) => (
              <option key={a.id} value={a.symbol}>
                {a.symbol} — {a.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            label="Fiat"
            value={draftFiat}
            onChange={setDraftFiat}
            placeholder="All currencies"
          >
            {fiats.map((f) => (
              <option key={f.code} value={f.code}>
                {f.code} — {f.name}
              </option>
            ))}
          </FilterSelect>
          <button className="btn-primary text-xs" onClick={applyFilter}>
            Filter
          </button>
          <button
            className="btn-secondary text-xs"
            onClick={resetFilter}
            disabled={!hasFilter && draftAsset === '' && draftFiat === ''}
          >
            Reset
          </button>
        </div>
        {hasFilter && (
          <p className="text-xs text-muted-foreground">
            Filtering by{' '}
            <span className="font-medium text-foreground">
              {[appliedAsset, appliedFiat].filter(Boolean).join(' / ')}
            </span>
          </p>
        )}
      </div>

      <div className="card overflow-x-auto">
        {loading ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : ads.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {hasFilter ? 'No ads match your filters.' : 'No active ads yet.'}
          </p>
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
                <th className="px-2">Posted</th>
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
                  <td className="px-2 text-xs text-muted-foreground">
                    {ad.createdAt ? new Date(ad.createdAt).toLocaleString() : '—'}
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

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Page {page} · showing {ads.length} ad{ads.length === 1 ? '' : 's'} (newest first)
        </span>
        <div className="flex gap-2">
          <button
            className="btn-secondary text-xs"
            disabled={offset === 0 || loading}
            onClick={goPrev}
          >
            Prev
          </button>
          <button
            className="btn-secondary text-xs"
            disabled={ads.length < LIMIT || loading}
            onClick={goNext}
          >
            Next
          </button>
        </div>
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

function FilterSelect({
  label,
  value,
  onChange,
  placeholder,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  children: React.ReactNode;
}) {
  return (
    <label className="text-xs text-muted-foreground space-y-1">
      <div>{label}</div>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {children}
      </select>
    </label>
  );
}
