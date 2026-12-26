import { createContext, useContext } from 'react'

/** Mirrors UserRead in backend/app/schemas/auth.py. */
export type User = {
  id: string
  email: string
  display_name: string
  research_interests: string[]
  experience: Experience | null
  /** Where onboarding resumes. */
  onboarding_step: OnboardingStep
  /** When it was finished or skipped; null sends the user to /welcome. */
  onboarding_completed_at: string | null
}
export type Experience = 'new' | 'some' | 'regular'
export type OnboardingStep = 'name' | 'interests' | 'workspace' | 'start'

export type Session = {
  user: User
  /** After a change the API has confirmed: pass the record it returned. */
  updateUser: (user: User) => void
  signOut: () => Promise<void>
}

export const SessionContext = createContext<Session | null>(null)

/** The signed-in user. Every page inside the app shell has one (SessionGate). */
export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useSession must be used inside <SessionGate>')
  return session
}
