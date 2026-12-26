// The signed-in user's profile and onboarding progress (PATCH /auth/me,
// backend/app/schemas/auth.py). Both live on the user record.

import type { Experience, OnboardingStep, User } from '@/app/session-context'
import { apiRequest } from '@/lib/api-client'

/** Only the fields to change. `experience: null` clears it. */
export type ProfileChanges = {
  display_name?: string
  research_interests?: string[]
  experience?: Experience | null
  onboarding_step?: OnboardingStep
  onboarding_completed?: true
}

export function updateProfile(changes: ProfileChanges): Promise<User> {
  return apiRequest<User>('/auth/me', { method: 'PATCH', body: changes })
}
