import * as React from 'react'
import { cn } from '@/lib/utils'

// Source from shadcn/ui (radix-nova), restyled for Axiom's tokens.
// Boundary uses `input` (line-strong, >= 3:1). Invalid: set aria-invalid="true".
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-8 w-full min-w-0 rounded-sm border border-input bg-card px-2.5 text-sm text-foreground shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--ink)_6%,transparent)]',
        'transition-colors placeholder:text-subtle-foreground',
        'hover:border-muted-foreground focus-visible:border-ring focus-visible:outline-offset-0',
        'aria-invalid:border-destructive aria-invalid:focus-visible:outline-destructive',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input',
        'file:mr-2 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
