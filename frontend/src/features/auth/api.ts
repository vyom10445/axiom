// Accounts and sessions (backend/app/api/routes/auth.py). The session itself is an HttpOnly
// cookie: the browser stores and sends it, and no JavaScript, this file included, can read it.

import type { User } from '@/app/session-context'
import { apiRequest } from '@/lib/api-client'

export type Credentials = { email: string; password: string }

export function getMe(signal?: AbortSignal): Promise<User> {
  return apiRequest<User>('/auth/me', { signal })
}

export function signIn(body: Credentials): Promise<User> {
  return apiRequest<User>('/auth/signin', { method: 'POST', body })
}

/** Whether creating an account needs an invite code (SIGNUP_INVITE_CODE in the backend). */
export function getSignUpOptions(signal?: AbortSignal): Promise<{ invite_required: boolean }> {
  return apiRequest('/auth/signup', { signal })
}

export function signUp(body: Credentials & { display_name: string; invite_code?: string }): Promise<User> {
  return apiRequest<User>('/auth/signup', { method: 'POST', body })
}

export function signOut(): Promise<void> {
  return apiRequest<void>('/auth/signout', { method: 'POST' })
}
