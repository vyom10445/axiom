import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { useTheme } from '@/hooks/useTheme'

/** Switches between dark and light. Used by the app's toolbar and the public header. */
export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme()
  return (
    <Tooltip label={theme === 'dark' ? 'Light theme' : 'Dark theme'}>
      <Button variant="ghost" size="icon" aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggleTheme}>
        {/* Keyed so the new icon turns in when the theme changes. */}
        <span key={theme} className="grid place-items-center motion-safe:animate-[pop-in_200ms_var(--ease-spring)]">
          {theme === 'dark' ? <Sun /> : <Moon />}
        </span>
      </Button>
    </Tooltip>
  )
}
