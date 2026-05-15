'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LoginDtoSchema, type LoginDto } from '@exchange/shared';
import { api, ApiError } from '@/lib/api';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export default function LoginPage() {
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const qc = useQueryClient();
  const form = useForm<LoginDto>({ resolver: zodResolver(LoginDtoSchema) });

  async function onSubmit(values: LoginDto) {
    setErr(null);
    try {
      await api.post('/auth/login', values);
      await qc.invalidateQueries({ queryKey: ['me'] });
      router.push('/dashboard');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Login failed');
    }
  }

  return (
    <div className="max-w-md mx-auto card space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Log in</h1>
        <p className="text-muted-foreground text-sm">Welcome back.</p>
      </div>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <label className="label">Email</label>
          <input className="input" type="email" autoComplete="email" {...form.register('email')} />
          {form.formState.errors.email && (
            <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <label className="label">Password</label>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            {...form.register('password')}
          />
          {form.formState.errors.password && (
            <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
          )}
        </div>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button className="btn-primary w-full" disabled={form.formState.isSubmitting}>
          Log in
        </button>
      </form>
      <div className="text-sm text-muted-foreground flex justify-between">
        <Link href="/forgot-password" className="hover:underline">
          Forgot password?
        </Link>
        <Link href="/signup" className="hover:underline">
          Create account
        </Link>
      </div>
      <div className="border-t border-border pt-4">
        <a className="btn-secondary w-full" href="/api-proxy/auth/google">
          Continue with Google
        </a>
      </div>
    </div>
  );
}
