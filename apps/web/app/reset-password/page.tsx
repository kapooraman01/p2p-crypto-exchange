'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ResetPasswordDtoSchema, type ResetPasswordDto } from '@exchange/shared';
import { api, ApiError } from '@/lib/api';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, Suspense } from 'react';

function Inner() {
  const router = useRouter();
  const params = useSearchParams();
  const tokenFromUrl = params.get('token') || '';
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const form = useForm<ResetPasswordDto>({
    resolver: zodResolver(ResetPasswordDtoSchema),
    defaultValues: { token: tokenFromUrl, password: '' },
  });

  async function onSubmit(v: ResetPasswordDto) {
    setErr(null);
    try {
      await api.post('/auth/reset-password', v);
      setDone(true);
      setTimeout(() => router.push('/login'), 1500);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Reset failed');
    }
  }

  return (
    <div className="max-w-md mx-auto card space-y-6">
      <h1 className="text-2xl font-bold">Choose a new password</h1>
      {done ? (
        <p className="text-sm text-success">Password updated. Redirecting to login...</p>
      ) : (
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="label">Reset token</label>
            <input className="input" {...form.register('token')} />
          </div>
          <div className="space-y-1.5">
            <label className="label">New password</label>
            <input className="input" type="password" {...form.register('password')} />
            {form.formState.errors.password && (
              <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
            )}
          </div>
          {err && <p className="text-sm text-destructive">{err}</p>}
          <button className="btn-primary w-full" disabled={form.formState.isSubmitting}>
            Update password
          </button>
        </form>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
