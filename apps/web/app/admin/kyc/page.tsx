'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

type PendingKyc = {
  id: string;
  userId: string;
  user: { username: string; email: string; displayName: string };
  fullName: string;
  country: string;
  documentRef: string | null;
  createdAt: string;
};

export default function AdminKycPage() {
  const { data: me, isLoading: meLoading } = useMe();
  const router = useRouter();
  const qc = useQueryClient();

  useEffect(() => {
    if (meLoading) return;
    if (!me) router.replace('/login');
    else if (me.role !== 'ADMIN') router.replace('/dashboard');
  }, [me, meLoading, router]);

  const { data: pending, isLoading } = useQuery<PendingKyc[]>({
    queryKey: ['admin', 'kyc'],
    queryFn: () => api.get('/admin/kyc/pending'),
    enabled: !!me && me.role === 'ADMIN',
  });

  const review = useMutation({
    mutationFn: ({ id, decision, reason }: { id: string; decision: 'APPROVE' | 'REJECT'; reason?: string }) =>
      api.post(`/admin/kyc/${id}/review`, { decision, reason }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'kyc'] }),
  });

  if (!me || me.role !== 'ADMIN') return null;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">KYC review queue</h1>
      {isLoading && <p className="text-muted-foreground">Loading...</p>}
      {pending?.length === 0 && <p className="text-muted-foreground">No pending submissions.</p>}
      <div className="space-y-3">
        {pending?.map((p) => (
          <div key={p.id} className="card space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-semibold">
                  @{p.user.username} <span className="text-muted-foreground">({p.user.email})</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  Submitted {new Date(p.createdAt).toLocaleString()}
                </p>
              </div>
            </div>
            <dl className="grid sm:grid-cols-3 text-sm gap-2">
              <div>
                <dt className="text-muted-foreground">Full name</dt>
                <dd>{p.fullName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Country</dt>
                <dd>{p.country}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Doc ref</dt>
                <dd>{p.documentRef || '—'}</dd>
              </div>
            </dl>
            <div className="flex gap-2">
              <button
                className="btn-primary text-xs"
                onClick={() => review.mutate({ id: p.id, decision: 'APPROVE' })}
              >
                Approve
              </button>
              <button
                className="btn-destructive text-xs"
                onClick={() =>
                  review.mutate({
                    id: p.id,
                    decision: 'REJECT',
                    reason: window.prompt('Rejection reason?') || 'rejected by admin',
                  })
                }
              >
                Reject
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
