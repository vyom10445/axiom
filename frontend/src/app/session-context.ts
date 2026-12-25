import { createContext, useContext } from 'react'

/** Mirrors UserRead in backend/app/schemas/auth.py. */
export type User = { id: string; email: string; display_name: string }

export type Session = { user: User; signOut: () => Promise<void> }

export const SessionContext = createContext<Session | null>(null)

/** The signed-in user. Every page inside the app shell has one (SessionGate). */
export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useSession must be used inside <SessionGate>')
  return session
}
