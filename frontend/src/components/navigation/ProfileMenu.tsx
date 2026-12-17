import { ChevronsUpDown, Command, LogIn, Moon, Palette, Sun, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router'
import { MOD_KEY, useCommandPalette } from '@/components/command/command-palette-context'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { useTheme } from '@/hooks/useTheme'

/**
 * The account slot at the foot of the sidebar. Authentication isn't built yet,
 * so it says so plainly ("Local session") instead of showing a fake user, and
 * holds the preferences that don't depend on an account.
 */
export function ProfileMenu() {
  const { theme, toggleTheme } = useTheme()
  const palette = useCommandPalette()
  const navigate = useNavigate()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="group flex h-11 w-full items-center gap-2.5 rounded-sm px-2 text-left transition-colors hover:bg-accent data-[state=open]:bg-accent">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-card text-muted-foreground shadow-raised [&_svg]:size-4">
          <UserRound aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate type-subheading text-foreground">Local session</span>
          <span className="block truncate type-meta text-subtle-foreground">Not signed in</span>
        </span>
        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-subtle-foreground transition-colors group-hover:text-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width)">
        <DropdownMenuLabel>Preferences</DropdownMenuLabel>
        <DropdownMenuItem onSelect={toggleTheme}>
          {theme === 'dark' ? <Sun /> : <Moon />}
          {theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={palette.open}>
          <Command />
          Command palette
          <Kbd className="ml-auto">{MOD_KEY} K</Kbd>
        </DropdownMenuItem>
        {import.meta.env.DEV && (
          <DropdownMenuItem onSelect={() => navigate('/design-system')}>
            <Palette />
            Design system
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled>
          <LogIn />
          <span className="flex flex-col">
            Sign in
            <span className="type-meta text-subtle-foreground">Accounts aren't available yet</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
