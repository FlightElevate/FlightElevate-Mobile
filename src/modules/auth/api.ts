import { api } from '@/modules/core/api';

import type { User } from './types';

export async function login(email: string, password: string): Promise<{ token: string; user: User }> {
  const { data } = await api<{ token: string; user: User }>('/auth/login', {
    method: 'POST',
    body: { email: email.trim(), password },
    auth: false,
  });
  return data;
}

export async function fetchMe(): Promise<User> {
  const { data } = await api<User | { user: User }>('/auth/me');
  return 'user' in data ? data.user : data;
}

export async function logout(): Promise<void> {
  await api('/auth/logout', { method: 'POST' });
}
