import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, Outlet, useLocation, useMatches } from 'react-router'
import { PUBLIC_PAGE, type Session, SessionContext, type User } from '@/app/session-context'
import { SIGN_IN, WELCOME, withNext } from '@/app/session-path'
import { Wordmark } from '@/components/brand/AxiomMark'
import { ErrorNotice } from '@/components/ErrorNotice'
import { LoadingScreen } from '@/components/LoadingScreen'
import { ApiError, onSignedOut } from '@/lib/api-client'
import { getMe, signOut as requestSignOut } from './api'

type State =
  | { status: 'checking' }
  | { status: 'signed-in'; user: User }
  /** `ended`: there was a session on this page, and it stopped being valid. */
  | { status: 'signed-out'; ended: boolean }
  | { status: 'unavailable'; error: ApiError }

/**
 * Whether this browser was signed in last time. Only a guess at which frame to draw first on a
 * public page, so a visitor doesn't wait for an API that may be asleep; it opens nothing.
 */
const HINT = 'axiom-signed-in'
function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(HINT) !== null
  } catch {
    return false
  }
}
function rememberSignedIn(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(HINT, '1')
    else localStorage.removeItem(HINT)
  } catch {
    // Storage is blocked: a public page starts in the visitor's frame.
  }
}

const isSignedOut = (error: unknown) => error instanceof ApiError && error.status === 401

/**
 * Stands in front of every app page: asks the API who is signed in, then shows the page or
 * leads to sign-in and back again. A new account goes to /welcome first, until it is finished
 * or skipped there. A public page (`handle: PUBLIC_PAGE`) opens without a session.
 *
 * This is for the person's convenience, not for security. Anyone can change what their own
 * browser runs, so the API checks the session on every request; without one these pages
 * would open and stay empty.
 */
export function SessionGate() {
  const [state, setState] = useState<State>({ status: 'checking' })
  const [attempt, setAttempt] = useState(0)
  const location = useLocation()
  const isPublic = useMatches().some((match) => match.handle === PUBLIC_PAGE)
  const [expected] = useState(wasSignedIn)

  useEffect(() => {
    const controller = new AbortController()
    getMe(controller.signal)
      .then((user) => setState({ status: 'signed-in', user }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        // Not being able to ask is not the same as being signed out: signing in wouldn't help.
        if (isSignedOut(error)) setState({ status: 'signed-out', ended: false })
        else setState({ status: 'unavailable', error: error instanceof ApiError ? error : new ApiError(String(error), 0) })
      })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    if (state.status === 'signed-in' || state.status === 'signed-out') rememberSignedIn(state.status === 'signed-in')
  }, [state.status])

  // Any request can discover that the session is over (expired, or signed out in another tab).
  useEffect(() => onSignedOut(() => setState((s) => (s.status === 'signed-in' ? { status: 'signed-out', ended: true } : s))), [])

  // The cookie belongs to the browser, not the tab: another tab may have signed in as someone
  // else. Ask again when this one is looked at, or it would show one person's name on
  // another person's records.
  const userId = state.status === 'signed-in' ? state.user.id : null
  useEffect(() => {
    if (!userId) return
    const check = () => {
      if (document.visibilityState !== 'visible') return
      getMe()
        .then((user) => {
          if (user.id !== userId) window.location.reload()
        })
        .catch(() => {}) // signed out: onSignedOut handles it; unreachable: the page's own requests say so
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [userId])

  const signOut = useCallback(async () => {
    await requestSignOut()
    // A full page load, not a route change: it drops everything this user had in memory.
    window.location.assign('/')
  }, [])
  const updateUser = useCallback((user: User) => setState((s) => (s.status === 'signed-in' ? { ...s, user } : s)), [])
  const session = useMemo<Session | null>(() => (state.status === 'signed-in' ? { user: state.user, updateUser, signOut } : null), [state, updateUser, signOut])

  if (isPublic && state.status !== 'signed-in' && !(state.status === 'checking' && expected)) return <Outlet />
  if (state.status === 'checking') return <LoadingScreen />
  if (state.status === 'signed-out') {
    return <Navigate replace to={withNext(SIGN_IN, location.pathname + location.search + location.hash)} state={{ ended: state.ended }} />
  }
  if (state.status === 'unavailable') {
    return (
      <main className="grid min-h-dvh content-center justify-items-center gap-8 bg-background px-5 py-12">
        <Wordmark className="text-xl" />
        <ErrorNotice
          title="Axiom can't check who is signed in"
          error={state.error}
          onRetry={() => {
            setState({ status: 'checking' })
            setAttempt((n) => n + 1)
          }}
          className="max-w-[30rem]"
        />
      </main>
    )
  }
  if (state.user.onboarding_completed_at === null && location.pathname !== WELCOME) {
    return <Navigate replace to={withNext(WELCOME, location.pathname + location.search + location.hash)} />
  }
  return (
    <SessionContext value={session}>
      <Outlet />
    </SessionContext>
  )
}
