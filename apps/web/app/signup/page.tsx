'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { SignupDtoSchema, type SignupDto } from '@exchange/shared';
import { api, ApiError } from '@/lib/api';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export default function SignupPage() {
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const qc = useQueryClient();
  const form = useForm<SignupDto>({ resolver: zodResolver(SignupDtoSchema) });

  async function onSubmit(values: SignupDto) {
    setErr(null);
    try {
      await api.post('/auth/signup', values);
      await qc.invalidateQueries({ queryKey: ['me'] });
      router.push('/dashboard');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Signup failed');
    }
  }

  return (
    <div className="max-w-md mx-auto card space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Create account</h1>
        <p className="text-muted-foreground text-sm">It only takes a minute.</p>
      </div>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <label className="label">Email</label>
          <input className="input" type="email" {...form.register('email')} />
          {form.formState.errors.email && (
            <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <label className="label">Username</label>
          <input className="input" {...form.register('username')} />
          {form.formState.errors.username && (
            <p className="text-xs text-destructive">{form.formState.errors.username.message}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <label className="label">Display name</label>
          <input className="input" {...form.register('displayName')} />
          {form.formState.errors.displayName && (
            <p className="text-xs text-destructive">{form.formState.errors.displayName.message}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <label className="label">Password</label>
          <input className="input" type="password" {...form.register('password')} />
          {form.formState.errors.password && (
            <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
          )}
        </div>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button className="btn-primary w-full" disabled={form.formState.isSubmitting}>
          Create account
        </button>
      </form>
      <div className="text-sm text-muted-foreground text-center">
        Already have an account?{' '}
        <Link href="/login" className="hover:underline">
          Log in
        </Link>
      </div>
    </div>
  );
}
