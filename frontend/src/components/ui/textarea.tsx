import * as React from 'react'
import { cn } from '@/lib/utils'

// Source from shadcn/ui (radix-nova), restyled for Axiom's tokens; matches Input.
// `field-sizing: content` grows the box with its text (between min-h and max-h)
// where supported; elsewhere it scrolls. Invalid: set aria-invalid="true".
function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'field-sizing-content min-h-20 max-h-80 w-full min-w-0 resize-y rounded-sm border border-input bg-card px-2.5 py-2 text-sm leading-relaxed text-foreground',
        'shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--ink)_6%,transparent)]',
        'transition-colors placeholder:text-subtle-foreground',
        'hover:border-muted-foreground focus-visible:border-ring focus-visible:outline-offset-0',
        'aria-invalid:border-destructive aria-invalid:focus-visible:outline-destructive',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
