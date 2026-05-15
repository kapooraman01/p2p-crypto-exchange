'use client';

import { useQuery } from '@tanstack/react-query';
import type { MeResponse } from '@exchange/shared';
import { api, ApiError } from './api';

export function useMe() {
  return useQuery<MeResponse | null>({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.get<MeResponse>('/auth/me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 30_000,
  });
}
