'use client';

import { useMe } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import Link from 'next/link';

export default function AdminPage() {
  const { data: me, isLoading } = useMe();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace('/login');
    else if (me.role !== 'ADMIN') router.replace('/dashboard');
  }, [me, isLoading, router]);

  if (isLoading || !me || me.role !== 'ADMIN') return null;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Admin panel</h1>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Link href="/admin/users" className="card hover:shadow-md transition-shadow">
          <h2 className="font-semibold">Users</h2>
          <p className="text-sm text-muted-foreground">List, ban, force-relogin.</p>
        </Link>
        <Link href="/admin/kyc" className="card hover:shadow-md transition-shadow">
          <h2 className="font-semibold">KYC review</h2>
          <p className="text-sm text-muted-foreground">Approve or reject pending submissions.</p>
        </Link>
        <Link href="/admin/withdrawals" className="card hover:shadow-md transition-shadow">
          <h2 className="font-semibold">Withdrawal approvals</h2>
          <p className="text-sm text-muted-foreground">Review queued crypto withdrawals.</p>
        </Link>
        <Link href="/admin/disputes" className="card hover:shadow-md transition-shadow">
          <h2 className="font-semibold">Dispute console</h2>
          <p className="text-sm text-muted-foreground">Force release / refund on stuck orders.</p>
        </Link>
        <Link href="/admin/ledger" className="card hover:shadow-md transition-shadow">
          <h2 className="font-semibold">Ledger explorer</h2>
          <p className="text-sm text-muted-foreground">Transactions, activity, and orphans.</p>
        </Link>
      </div>
    </div>
  );
}
