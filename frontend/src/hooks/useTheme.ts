import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'axiom-theme'
const listeners = new Set<() => void>()

/*
 * The theme lives on <html data-theme="…">, not in React state, because:
 *  1. Dark is the default (no attribute). index.html applies a saved light
 *     choice with a tiny inline script BEFORE React loads, so it never flashes;
 *  2. several components (the toolbar toggle, the command palette) read and
 *     change it, and must stay in sync.
 * useSyncExternalStore is React's tool for subscribing to state that lives
 * outside React: every component using this hook re-renders on a change.
 */
function read(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function apply(theme: Theme) {
  if (theme === 'light') document.documentElement.dataset.theme = 'light'
  else delete document.documentElement.dataset.theme
  // Notify subscribers after the attribute changes (inside a view transition
  // this callback runs asynchronously, so notifying earlier would read the old theme).
  listeners.forEach((l) => l())
}

export function setTheme(theme: Theme) {
  // Cross-fade the whole page where the browser supports View Transitions;
  // elsewhere (and with reduced motion) the switch is instant.
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (document.startViewTransition && !reduce) document.startViewTransition(() => apply(theme))
  else apply(theme)
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Storage can be unavailable (private mode, blocked cookies); the theme still applies for this visit.
  }
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read, () => 'dark' as const)
  return { theme, setTheme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') }
}
