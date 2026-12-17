import { createContext, useContext } from 'react'

// Kept apart from CommandPalette.tsx so that file exports only components
// (React Fast Refresh can then hot-swap it without losing state).

export const CommandPaletteContext = createContext<{ open: () => void } | null>(null)

/** Open the command palette from anywhere inside the app shell. */
export function useCommandPalette() {
  const ctx = useContext(CommandPaletteContext)
  if (!ctx) throw new Error('useCommandPalette must be used inside <CommandPaletteProvider>')
  return ctx
}

/** "Ctrl" on Windows/Linux, "⌘" on macOS, for shortcut hints. */
export const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
