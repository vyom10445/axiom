import { ChevronDown } from 'lucide-react'
import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * A styled native <select>, matching Input. The browser's own control: keyboard
 * use, type-to-select, screen-reader support and the mobile picker all work
 * without code. Use it for a choice among a short list of plain options; a
 * custom listbox (Radix Select) is only worth it when options need rich content.
 */
function NativeSelect({ className, children, ...props }: React.ComponentProps<'select'>) {
  return (
    <span data-slot="native-select" className={cn('relative inline-flex min-w-0', className)}>
      <select
        className={cn(
          'h-8 w-full min-w-0 cursor-pointer appearance-none rounded-sm border border-input bg-card pr-8 pl-2.5 text-sm text-foreground',
          'shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--ink)_6%,transparent)] transition-colors',
          'hover:border-muted-foreground focus-visible:border-ring focus-visible:outline-offset-0',
          'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input',
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
    </span>
  )
}

export { NativeSelect }
