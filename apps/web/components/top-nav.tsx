'use client';

import Link from 'next/link';
import { useMe } from '@/lib/auth';
import { useApi } from '@/lib/api';
import { useRouter } from 'next/navigation';

export function TopNav() {
  const { data: me } = useMe();
  const api = useApi();
  const router = useRouter();

  async function logout() {
    await api.post('/auth/logout');
    await router.refresh();
    router.push('/');
  }

  return (
    <header className="border-b border-border bg-background">
      <div className="container mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
        <Link href="/" className="font-bold text-lg">
          P2P Exchange
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          {me ? (
            <>
              <Link href="/marketplace" className="hover:underline">
                Marketplace
              </Link>
              <Link href="/dashboard" className="hover:underline">
                Dashboard
              </Link>
              <Link href="/orders" className="hover:underline">
                Orders
              </Link>
              <Link href="/wallet" className="hover:underline">
                Wallet
              </Link>
              <Link href="/support" className="hover:underline">
                Support
              </Link>
              <Link href="/kyc" className="hover:underline">
                KYC
              </Link>
              {me.role === 'ADMIN' && (
                <Link href="/admin" className="hover:underline">
                  Admin
                </Link>
              )}
              <span className="text-muted-foreground">@{me.username}</span>
              <button onClick={logout} className="btn-secondary py-1 px-3 text-xs">
                Logout
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="hover:underline">
                Login
              </Link>
              <Link href="/signup" className="btn-primary py-1 px-3 text-xs">
                Sign up
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
