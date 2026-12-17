import type { LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { cn } from '@/lib/utils'
import type { StageId } from '@/types/module'

type NavItemProps = {
  to: string
  icon: LucideIcon
  children: React.ReactNode
  /** Colors the icon in its stage hue, so the stage reads at a glance. */
  stage?: StageId
  /** Match the path exactly (needed for "/", which would otherwise match every page). */
  end?: boolean
  onNavigate?: () => void
}

/**
 * A primary navigation entry. React Router's NavLink sets aria-current="page"
 * on the current route; styles key off that attribute, so the active state is
 * the same one assistive technology announces.
 *
 * The current item lifts off the chassis onto the raised plane (a white pill
 * with a shadow), the same plane the sheet's objects sit on.
 */
export function NavItem({ to, icon: Icon, children, stage, end, onNavigate }: NavItemProps) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={cn(
        'group flex h-8 items-center gap-2.5 rounded-sm px-2 type-body text-muted-foreground no-underline',
        'transition-[background-color,color,box-shadow,scale] duration-150 hover:bg-accent hover:text-foreground active:scale-[0.985] active:bg-pressed',
        'aria-[current=page]:bg-card aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:shadow-raised aria-[current=page]:hover:bg-card-hover',
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn('size-4 shrink-0 transition-transform duration-150 group-hover:scale-110', stage && STAGE_STYLES[stage].text)}
      />
      <span className="truncate">{children}</span>
    </NavLink>
  )
}
