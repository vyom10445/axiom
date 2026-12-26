// Where the sign-in and welcome pages are, and how they remember where the visitor was going.
// No imports: tested by session-path.test.ts.

export const SIGN_IN = '/signin'
export const SIGN_UP = '/signup'
export const WELCOME = '/welcome'

/** Where to land after signing in when nothing else was asked for. The same as APP_HOME (a test checks). */
const HOME = '/app'

/** `/signin?next=/reader/1?page=4`, encoded. The dashboard needs no `next`. */
export function withNext(page: typeof SIGN_IN | typeof SIGN_UP | typeof WELCOME, next: string): string {
  return next === HOME ? page : `${page}?next=${encodeURIComponent(next)}`
}

/**
 * The path to open after signing in, from `?next=`. Anyone can write that part of a link, so
 * only a path inside Axiom is accepted: `//evil.example` and `https://evil.example` would
 * otherwise send someone to a copy of Axiom right after they typed their password (an
 * "open redirect").
 */
export function safeNext(next: string | null): string {
  if (!next?.startsWith('/')) return HOME
  let url: URL
  try {
    // Resolve it as a browser would: `/\evil.example` and `/<tab>/evil.example` also leave the site.
    url = new URL(next, 'https://axiom.invalid')
  } catch {
    return HOME
  }
  if (url.origin !== 'https://axiom.invalid' || url.pathname.startsWith('//')) return HOME
  if (['/', SIGN_IN, SIGN_UP, WELCOME].includes(url.pathname)) return HOME
  return url.pathname + url.search + url.hash
}
