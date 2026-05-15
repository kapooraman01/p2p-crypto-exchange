'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { StartKycDtoSchema, type StartKycDto, type KycRecordResponse } from '@exchange/shared';
import { api, ApiError } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

export default function KycPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [err, setErr] = useState<string | null>(null);

  const { data: kyc, refetch } = useQuery<KycRecordResponse>({
    queryKey: ['kyc'],
    queryFn: () => api.get('/kyc/me'),
    enabled: !!me,
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 2000 : false),
  });

  const form = useForm<StartKycDto>({
    resolver: zodResolver(StartKycDtoSchema),
    defaultValues: { fullName: me?.displayName || '' },
  });

  async function onSubmit(v: StartKycDto) {
    setErr(null);
    try {
      await api.post('/kyc/start', v);
      await refetch();
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Failed to start KYC');
    }
  }

  if (!me) {
    return <p className="text-muted-foreground">You must be logged in to start KYC.</p>;
  }

  const status = kyc?.status || me.kycStatus;

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">KYC verification</h1>
        <p className="text-muted-foreground text-sm">
          This is a mock KYC step for the MVP. In production a real provider (e.g. Sumsub) handles
          identity verification.
        </p>
      </div>

      <div className="card flex items-center justify-between">
        <span className="text-sm text-muted-foreground">Current status</span>
        <span
          className={
            status === 'APPROVED'
              ? 'badge-success'
              : status === 'PENDING'
                ? 'badge-warning'
                : status === 'REJECTED'
                  ? 'badge-destructive'
                  : 'badge'
          }
        >
          {status}
        </span>
      </div>

      {(status === 'NONE' || status === 'REJECTED') && (
        <form onSubmit={form.handleSubmit(onSubmit)} className="card space-y-4">
          <div className="space-y-1.5">
            <label className="label">Full legal name</label>
            <input className="input" {...form.register('fullName')} />
          </div>
          <div className="space-y-1.5">
            <label className="label">Country</label>
            <input className="input" {...form.register('country')} />
          </div>
          <div className="space-y-1.5">
            <label className="label">Document reference (optional)</label>
            <input className="input" {...form.register('documentRef')} placeholder="Mock value" />
          </div>
          {err && <p className="text-sm text-destructive">{err}</p>}
          <button className="btn-primary w-full" disabled={form.formState.isSubmitting}>
            Submit for verification
          </button>
        </form>
      )}

      {status === 'PENDING' && (
        <div className="card text-sm">
          <p>Your KYC submission is being reviewed.</p>
          <p className="text-muted-foreground mt-1">
            (In `auto` mode it flips to APPROVED after a short delay. In `admin` mode an admin must
            approve it.)
          </p>
        </div>
      )}

      {status === 'APPROVED' && (
        <div className="card text-sm">
          You're verified. You can now post ads, open orders, deposit, and withdraw.
        </div>
      )}
    </div>
  );
}
