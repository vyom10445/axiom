import type { LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router'
import { cn } from '@/lib/utils'

type NavItemProps = {
  to: string
  icon: LucideIcon
  children: React.ReactNode
  /** Match the path exactly (needed for "/", which would otherwise match every page). */
  end?: boolean
  onNavigate?: () => void
}

/**
 * A primary navigation entry. React Router's NavLink sets aria-current="page"
 * on the current route; styles key off that attribute, so the active state is
 * the same one assistive technology announces.
 */
export function NavItem({ to, icon: Icon, children, end, onNavigate }: NavItemProps) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={cn(
        'flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-sm text-muted-foreground',
        'transition-colors hover:bg-accent hover:text-foreground active:bg-pressed',
        // Current location: marked with the highlighter, like the page title.
        'aria-[current=page]:bg-highlight aria-[current=page]:font-semibold aria-[current=page]:text-highlight-foreground',
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="truncate">{children}</span>
    </NavLink>
  )
}
