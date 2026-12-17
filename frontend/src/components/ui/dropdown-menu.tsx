import { DropdownMenu as Menu } from 'radix-ui'
import * as React from 'react'
import { cn } from '@/lib/utils'

// Source pattern from shadcn/ui, restyled for Axiom's tokens.
// Radix handles the menu semantics: arrow keys move between items, typing
// jumps to an item, Escape closes and focus returns to the trigger.

const DropdownMenu = Menu.Root
const DropdownMenuTrigger = Menu.Trigger

function DropdownMenuContent({ className, sideOffset = 6, ...props }: React.ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        sideOffset={sideOffset}
        className={cn(
          'z-50 min-w-56 rounded-md bg-popover p-1 text-popover-foreground shadow-overlay',
          'origin-(--radix-dropdown-menu-content-transform-origin) motion-safe:animate-[pop-in_140ms_var(--ease-out)]',
          className,
        )}
        {...props}
      />
    </Menu.Portal>
  )
}

function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof Menu.Item>) {
  return (
    <Menu.Item
      className={cn(
        'flex h-8 cursor-default items-center gap-2.5 rounded-sm px-2 type-body text-foreground outline-none select-none',
        'data-highlighted:bg-accent data-disabled:cursor-not-allowed data-disabled:text-subtle-foreground',
        '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground',
        className,
      )}
      {...props}
    />
  )
}

function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof Menu.Label>) {
  return <Menu.Label className={cn('px-2 pt-2 pb-1 type-meta text-subtle-foreground', className)} {...props} />
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />
}

export { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger }
