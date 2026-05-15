'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useMe } from '@/lib/auth';

interface Asset { id: string; symbol: string; name: string; decimals: number }
interface Fiat { code: string; name: string }
interface PaymentMethod {
  id: string;
  code: string;
  displayName: string;
  fieldSchema: {
    properties: Record<string, { type: string; label?: string; format?: string }>;
    required?: string[];
  };
}

interface PmField { key: string; label: string; required: boolean }

function schemaToFields(schema: PaymentMethod['fieldSchema']): PmField[] {
  const props = schema?.properties ?? {};
  const required = new Set(schema?.required ?? []);
  return Object.entries(props).map(([key, def]) => ({
    key,
    label: def?.label ?? key,
    required: required.has(key),
  }));
}

export default function NewAdPage() {
  const router = useRouter();
  const { data: me } = useMe();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [fiats, setFiats] = useState<Fiat[]>([]);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);

  const [kind, setKind] = useState<'BUY' | 'SELL'>('SELL');
  const [assetSymbol, setAssetSymbol] = useState('');
  const [fiat, setFiat] = useState('');
  const [pricePerUnit, setPricePerUnit] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [minOrderFiat, setMinOrderFiat] = useState('');
  const [maxOrderFiat, setMaxOrderFiat] = useState('');
  const [terms, setTerms] = useState('');
  const [selectedMethods, setSelectedMethods] = useState<Record<string, Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [a, f, m] = await Promise.all([
        api.get<Asset[]>('/reference/assets'),
        api.get<Fiat[]>('/reference/fiat-currencies'),
        api.get<PaymentMethod[]>('/payment-methods'),
      ]);
      setAssets(a); setFiats(f); setMethods(m);
      if (a.length) setAssetSymbol(a[0].symbol);
      if (f.length) setFiat(f[0].code);
    })().catch((e) => setError((e as Error).message));
  }, []);

  useEffect(() => {
    if (me && me.kycStatus !== 'APPROVED') router.replace('/kyc');
  }, [me, router]);

  function toggleMethod(id: string) {
    setSelectedMethods((cur) => {
      const next = { ...cur };
      if (id in next) delete next[id];
      else next[id] = {};
      return next;
    });
  }

  function setField(methodId: string, key: string, val: string) {
    setSelectedMethods((cur) => ({
      ...cur,
      [methodId]: { ...(cur[methodId] ?? {}), [key]: val },
    }));
  }

  async function submit() {
    setError(null);

    if (!assetSymbol) {
      setError('Pick an asset');
      return;
    }
    if (!fiat) {
      setError('Pick a fiat currency');
      return;
    }
    const decRe = /^\d+(\.\d+)?$/;
    for (const [label, v] of [
      ['Price per unit', pricePerUnit],
      ['Total', totalAmount],
      ['Min order', minOrderFiat],
      ['Max order', maxOrderFiat],
    ] as const) {
      if (!decRe.test(v)) {
        setError(`${label} must be a positive number (no symbols, no commas).`);
        return;
      }
    }
    if (parseFloat(maxOrderFiat) < parseFloat(minOrderFiat)) {
      setError('Max order must be greater than or equal to min order.');
      return;
    }
    if (parseFloat(maxOrderFiat) > parseFloat(totalAmount) * parseFloat(pricePerUnit)) {
      setError('Max order cannot exceed total × price.');
      return;
    }
    const pmEntries = Object.entries(selectedMethods);
    if (pmEntries.length === 0) {
      setError('Select at least one payment method.');
      return;
    }
    for (const [pmId, fields] of pmEntries) {
      const m = methods.find((x) => x.id === pmId);
      if (!m) continue;
      for (const req of m.fieldSchema?.required ?? []) {
        const v = (fields as any)?.[req];
        if (!v || String(v).trim() === '') {
          const label = m.fieldSchema.properties?.[req]?.label ?? req;
          setError(`${m.displayName}: "${label}" is required.`);
          return;
        }
      }
    }

    setBusy(true);
    try {
      const payload = {
        kind,
        assetSymbol,
        fiatCurrency: fiat,
        pricePerUnit,
        totalAmount,
        minOrderFiat,
        maxOrderFiat,
        terms: terms || undefined,
        paymentMethods: pmEntries.map(([paymentMethodId, fields]) => ({
          paymentMethodId,
          fields,
        })),
      };
      const ad = await api.post<{ id: string }>('/ads', payload);
      router.push(`/ads/${ad.id}`);
    } catch (e: any) {
      if (e instanceof ApiError && Array.isArray(e.details) && e.details.length > 0) {
        const first = e.details[0];
        const path = Array.isArray(first?.path) ? first.path.join('.') : '';
        setError(`${e.message}${path ? ` — ${path}: ${first?.message ?? ''}` : ''}`);
      } else {
        setError(e?.message ?? 'Failed to create ad');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold">Post a new ad</h1>
      <div className="card space-y-4">
        <div className="flex gap-2 text-sm">
          <button
            className={`px-3 py-1.5 rounded-md border ${kind === 'SELL' ? 'border-primary bg-primary/10' : 'border-border'}`}
            onClick={() => setKind('SELL')}
          >
            I want to sell crypto
          </button>
          <button
            className={`px-3 py-1.5 rounded-md border ${kind === 'BUY' ? 'border-primary bg-primary/10' : 'border-border'}`}
            onClick={() => setKind('BUY')}
          >
            I want to buy crypto
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Asset">
            <select className="input" value={assetSymbol} onChange={(e) => setAssetSymbol(e.target.value)}>
              {assets.map((a) => (
                <option key={a.id} value={a.symbol}>{a.symbol} — {a.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Fiat currency">
            <select className="input" value={fiat} onChange={(e) => setFiat(e.target.value)}>
              {fiats.map((f) => (
                <option key={f.code} value={f.code}>{f.code} — {f.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Price per unit (fiat)">
            <input className="input" value={pricePerUnit} onChange={(e) => setPricePerUnit(e.target.value)} placeholder="e.g. 2000.00" />
          </Field>
          <Field label={`Total ${kind === 'SELL' ? 'to sell' : 'to buy'} (crypto units)`}>
            <input className="input" value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} placeholder="e.g. 0.5" />
          </Field>
          <Field label="Min order (fiat)">
            <input className="input" value={minOrderFiat} onChange={(e) => setMinOrderFiat(e.target.value)} placeholder="50" />
          </Field>
          <Field label="Max order (fiat)">
            <input className="input" value={maxOrderFiat} onChange={(e) => setMaxOrderFiat(e.target.value)} placeholder="1000" />
          </Field>
        </div>

        <Field label="Terms (optional)">
          <textarea className="input min-h-20" value={terms} onChange={(e) => setTerms(e.target.value)} />
        </Field>

        <div className="space-y-3">
          <h2 className="text-sm font-medium">Payment methods you accept</h2>
          <p className="text-xs text-muted-foreground">
            Tick at least one method and fill in the required fields. These are encrypted at rest and
            only revealed to the counterparty in an order.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {methods.length === 0 && (
              <p className="text-sm text-muted-foreground">No payment methods configured.</p>
            )}
            {methods.map((pm) => {
              const enabled = pm.id in selectedMethods;
              const schema = schemaToFields(pm.fieldSchema);
              return (
                <div key={pm.id} className="border border-border rounded-md p-3 space-y-2">
                  <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <input type="checkbox" checked={enabled} onChange={() => toggleMethod(pm.id)} />
                    <span>{pm.displayName}</span>
                    <span className="text-xs text-muted-foreground">({pm.code})</span>
                  </label>
                  {enabled && (
                    <div className="space-y-2">
                      {schema.length === 0 && (
                        <p className="text-xs text-muted-foreground">No additional fields.</p>
                      )}
                      {schema.map((f) => (
                        <input
                          key={f.key}
                          className="input"
                          placeholder={f.label + (f.required ? ' *' : '')}
                          value={selectedMethods[pm.id]?.[f.key] ?? ''}
                          onChange={(e) => setField(pm.id, f.key, e.target.value)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {error && <p className="text-destructive text-sm">{error}</p>}
        <div className="flex gap-3 justify-end">
          <button className="btn-secondary" onClick={() => router.back()}>Cancel</button>
          <button className="btn-primary" disabled={busy} onClick={submit}>
            {busy ? 'Posting…' : 'Post ad'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1 block text-sm">
      <div className="label">{label}</div>
      {children}
    </label>
  );
}
