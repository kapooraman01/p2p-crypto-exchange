'use client';

const API_BASE =
  typeof window === 'undefined'
    ? process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'
    : '/api-proxy';

export class ApiError extends Error {
  status: number;
  reasonCode?: string;
  details?: unknown;
  constructor(message: string, status: number, reasonCode?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.reasonCode = reasonCode;
    this.details = details;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let payload: any = null;
  const text = await res.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!res.ok) {
    const message =
      (payload && typeof payload === 'object' && payload.message) || res.statusText || 'Request failed';
    throw new ApiError(message, res.status, payload?.reasonCode, payload?.details);
  }
  return payload as T;
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T = any>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  delete: <T = any>(path: string) => request<T>('DELETE', path),
};

export function useApi() {
  return api;
}
