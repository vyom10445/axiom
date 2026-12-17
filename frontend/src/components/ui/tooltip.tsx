import { Tooltip as TooltipPrimitive } from 'radix-ui'
import * as React from 'react'
import { cn } from '@/lib/utils'
import { Kbd } from './kbd'

// Built on Radix Tooltip: shows on hover AND keyboard focus, hides on Escape,
// and is linked to its trigger with aria-describedby.
// Use for icon-only buttons and for teaching shortcuts. Never put essential
// information only in a tooltip: touch screens can't hover.

/** Wrap the app once. A short delay; moving between triggers then shows instantly. */
function TooltipProvider({ children }: { children: React.ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={350} skipDelayDuration={250}>
      {children}
    </TooltipPrimitive.Provider>
  )
}

type TooltipProps = {
  label: React.ReactNode
  /** Keyboard shortcut shown after the label, e.g. "Ctrl K". */
  shortcut?: string
  side?: 'top' | 'right' | 'bottom' | 'left'
  children: React.ReactElement
}

function Tooltip({ label, shortcut, side = 'bottom', children }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className={cn(
            'z-50 flex items-center gap-2 rounded-sm bg-popover px-2 py-1 type-meta text-popover-foreground shadow-overlay',
            'motion-safe:animate-[pop-in_120ms_var(--ease-out)]',
          )}
        >
          {label}
          {shortcut && <Kbd className="h-4 min-w-4 bg-transparent">{shortcut}</Kbd>}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

export { Tooltip, TooltipProvider }
