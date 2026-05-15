'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { ChatPanel } from '@/components/chat-panel';

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data: me } = useMe();
  const [order, setOrder] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');

  async function reload() {
    const o = await api.get(`/orders/${params.id}`);
    setOrder(o);
  }
  useEffect(() => {
    reload();
  }, [params.id]);

  if (!me || !order) return <p className="text-muted-foreground">Loading…</p>;

  const isBuyer = order.buyerId === me.id;
  const isSeller = order.sellerId === me.id;

  async function action(path: string, body?: any) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/orders/${order.id}/${path}`, body);
      await reload();
    } catch (e: any) {
      setError(e?.message ?? 'Action failed');
    } finally {
      setBusy(false);
    }
  }

  async function uploadProof(file: File) {
    setBusy(true);
    setError(null);
    try {
      const { uploadUrl, key } = await api.post<{ uploadUrl: string; key: string }>(
        `/orders/${order.id}/proof/upload-url`,
        { contentType: file.type, filename: file.name },
      );
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!res.ok) throw new Error('Upload failed');
      await action('mark-paid', { proofKey: key });
    } catch (e: any) {
      setError(e?.message ?? 'Upload failed');
    } finally {
      setBusy(false);
    }
  }

  async function openDispute() {
    if (disputeReason.trim().length < 3) {
      setError('Reason required (3+ chars)');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/orders/${order.id}/dispute`, { reason: disputeReason });
      await reload();
    } catch (e: any) {
      setError(e?.message ?? 'Could not open dispute');
    } finally {
      setBusy(false);
    }
  }

  async function viewProof() {
    const { url } = await api.get<{ url: string }>(`/orders/${order.id}/proof/download-url`);
    window.open(url, '_blank');
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Order {order.id.slice(0, 8)}</h1>
        <span className="badge">{order.status}</span>
      </div>

      <div className="card grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
        <Detail label="Role">{isBuyer ? 'Buyer' : isSeller ? 'Seller' : 'Observer'}</Detail>
        <Detail label="Crypto">
          {Number(order.cryptoAmount).toFixed(8)} {order.asset.symbol}
        </Detail>
        <Detail label="Fiat">
          {order.fiatAmount} {order.fiatCurrency}
        </Detail>
        <Detail label="Buyer">@{order.buyer.username}</Detail>
        <Detail label="Seller">@{order.seller.username}</Detail>
        <Detail label="Expires">{order.expiresAt ? new Date(order.expiresAt).toLocaleString() : '—'}</Detail>
      </div>

      <div className="card space-y-3">
        <h2 className="font-medium">Actions</h2>
        <div className="flex flex-wrap gap-3">
          {isSeller && order.status === 'CREATED' && (
            <button className="btn-primary text-xs" disabled={busy} onClick={() => action('accept')}>Accept</button>
          )}
          {isBuyer && (order.status === 'ACCEPTED') && (
            <label className="btn-primary text-xs cursor-pointer">
              <input
                type="file"
                className="hidden"
                accept="image/*,application/pdf"
                onChange={(e) => e.target.files && e.target.files[0] && uploadProof(e.target.files[0])}
              />
              Upload proof &amp; mark paid
            </label>
          )}
          {isSeller && order.status === 'PAID' && (
            <button className="btn-primary text-xs" disabled={busy} onClick={() => action('release')}>Release crypto</button>
          )}
          {(isBuyer || isSeller) && order.status === 'CREATED' && (
            <button className="btn-destructive text-xs" disabled={busy} onClick={() => action('cancel')}>Cancel order</button>
          )}
          {order.proofKey && (
            <button className="btn-secondary text-xs" onClick={viewProof}>View proof</button>
          )}
        </div>

        {(order.status === 'ACCEPTED' || order.status === 'PAID') && (
          <div className="border-t border-border pt-3 space-y-2">
            <h3 className="text-sm font-medium">Need help? Open a dispute.</h3>
            <textarea
              className="input min-h-16"
              placeholder="Explain the issue…"
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
            />
            <div className="text-right">
              <button className="btn-destructive text-xs" disabled={busy} onClick={openDispute}>Open dispute</button>
            </div>
          </div>
        )}

        {error && <p className="text-destructive text-sm">{error}</p>}
      </div>

      <ChatPanel orderId={order.id} />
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
