import { ChevronsUpDown, Code, Command, LogOut, Moon, Palette, Sun, UserRound } from 'lucide-react'
import { useSession } from '@/app/session-context'
import { useNavigate } from 'react-router'
import { useToast } from '@/components/feedback/toast-context'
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
import { REPOSITORY } from '@/lib/links'

/**
 * The account slot at the foot of the sidebar: who is signed in, preferences and signing out.
 */
export function ProfileMenu() {
  const { theme, toggleTheme } = useTheme()
  const palette = useCommandPalette()
  const navigate = useNavigate()
  const toast = useToast()
  const { user, signOut } = useSession()

  async function leave() {
    try {
      await signOut()
    } catch {
      // Say so: on a shared computer, believing you're signed out is the worse mistake.
      toast({ title: "You're still signed in", description: "Axiom couldn't be reached. Try signing out again.", tone: 'danger' })
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="group flex h-11 w-full items-center gap-2.5 rounded-sm px-2 text-left transition-colors hover:bg-accent data-[state=open]:bg-accent">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-card text-muted-foreground shadow-raised [&_svg]:size-4">
          <UserRound aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate type-subheading text-foreground">{user.display_name}</span>
          <span className="block truncate type-meta text-subtle-foreground">{user.email}</span>
        </span>
        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-subtle-foreground transition-colors group-hover:text-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width)">
        <DropdownMenuItem onSelect={() => navigate('/profile')}>
          <UserRound />
          Profile
        </DropdownMenuItem>
        <DropdownMenuSeparator />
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
        <DropdownMenuItem asChild>
          <a href={REPOSITORY} target="_blank" rel="noreferrer" className="no-underline">
            <Code />
            Source code
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={leave}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
