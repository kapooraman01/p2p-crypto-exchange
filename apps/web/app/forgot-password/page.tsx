'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ForgotPasswordDtoSchema, type ForgotPasswordDto } from '@exchange/shared';
import { api } from '@/lib/api';
import { useState } from 'react';

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const form = useForm<ForgotPasswordDto>({ resolver: zodResolver(ForgotPasswordDtoSchema) });

  async function onSubmit(v: ForgotPasswordDto) {
    await api.post('/auth/forgot-password', v).catch(() => {});
    setSent(true);
  }

  return (
    <div className="max-w-md mx-auto card space-y-6">
      <h1 className="text-2xl font-bold">Reset password</h1>
      {sent ? (
        <p className="text-sm">
          If an account with that email exists, a reset link has been sent. In development the link
          is printed to the API console.
        </p>
      ) : (
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="label">Email</label>
            <input className="input" type="email" {...form.register('email')} />
          </div>
          <button className="btn-primary w-full" disabled={form.formState.isSubmitting}>
            Send reset link
          </button>
        </form>
      )}
    </div>
  );
}
