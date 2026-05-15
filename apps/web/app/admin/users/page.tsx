'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

type AdminUser = {
  id: string;
  email: string;
  username: string;
  displayName: string;
  role: 'USER' | 'ADMIN';
  isActive: boolean;
  kycStatus: string;
  createdAt: string;
};

export default function AdminUsersPage() {
  const { data: me, isLoading: meLoading } = useMe();
  const router = useRouter();
  const qc = useQueryClient();

  useEffect(() => {
    if (meLoading) return;
    if (!me) router.replace('/login');
    else if (me.role !== 'ADMIN') router.replace('/dashboard');
  }, [me, meLoading, router]);

  const { data: users, isLoading } = useQuery<AdminUser[]>({
    queryKey: ['admin', 'users'],
    queryFn: () => api.get('/admin/users'),
    enabled: !!me && me.role === 'ADMIN',
  });

  const setActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.patch(`/admin/users/${id}/active`, { isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });

  if (!me || me.role !== 'ADMIN') return null;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Users</h1>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left">
            <tr>
              <th className="px-4 py-2">Username</th>
              <th className="px-4 py-2">Email</th>
              <th className="px-4 py-2">Role</th>
              <th className="px-4 py-2">Active</th>
              <th className="px-4 py-2">KYC</th>
              <th className="px-4 py-2">Action</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                  Loading...
                </td>
              </tr>
            )}
            {users?.map((u) => (
              <tr key={u.id} className="border-t border-border">
                <td className="px-4 py-2 font-medium">@{u.username}</td>
                <td className="px-4 py-2 text-muted-foreground">{u.email}</td>
                <td className="px-4 py-2">{u.role}</td>
                <td className="px-4 py-2">
                  <span className={u.isActive ? 'badge-success' : 'badge-destructive'}>
                    {u.isActive ? 'Active' : 'Banned'}
                  </span>
                </td>
                <td className="px-4 py-2">{u.kycStatus}</td>
                <td className="px-4 py-2">
                  <button
                    className="btn-secondary py-1 px-2 text-xs"
                    onClick={() => setActive.mutate({ id: u.id, isActive: !u.isActive })}
                  >
                    {u.isActive ? 'Ban' : 'Unban'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
