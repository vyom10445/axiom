import { cva, type VariantProps } from 'class-variance-authority'
import { LoaderCircle } from 'lucide-react'
import { Slot } from 'radix-ui'
import * as React from 'react'
import { cn } from '@/lib/utils'

// Source from shadcn/ui (radix-nova), restyled for Axiom's tokens.
// States: hover (one surface step lighter), active (pressed), focus-visible
// (global 2px ballpoint outline from index.css), disabled (dimmed, no hover), loading.
const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap select-none',
    'rounded-sm border border-transparent font-medium',
    'transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-50',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
    // While loading, the spinner replaces any icon passed as a child.
    'aria-busy:[&>svg:not([data-spinner])]:hidden',
  ],
  {
    variants: {
      variant: {
        /** The one main action in a view. Use at most one per region. */
        primary: 'bg-primary text-primary-foreground enabled:hover:bg-primary-hover enabled:active:bg-primary-pressed',
        /** Ordinary actions. */
        secondary: 'bg-secondary text-secondary-foreground enabled:hover:bg-pressed enabled:active:bg-card',
        /** Actions that need a visible boundary on busy surfaces (toolbars, canvases). */
        outline: 'border-input bg-transparent text-foreground enabled:hover:bg-accent enabled:active:bg-pressed',
        /** Low-emphasis actions: toolbars, icon buttons, inline controls. */
        ghost: 'bg-transparent text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground enabled:active:bg-pressed',
        /** Irreversible actions (delete, discard). */
        destructive:
          'border-destructive/40 bg-transparent text-destructive enabled:hover:bg-destructive/10 enabled:active:bg-destructive/20',
        /** Text action inside prose. */
        link: 'h-auto px-0 text-primary underline-offset-4 enabled:hover:underline',
      },
      size: {
        sm: 'h-7 px-2 text-xs [&_svg]:size-3.5',
        md: 'h-8 px-3 text-sm [&_svg]:size-4',
        lg: 'h-10 px-4 text-sm [&_svg]:size-4',
        icon: 'size-8 [&_svg]:size-4',
        'icon-sm': 'size-7 [&_svg]:size-3.5',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    /** Render the child element (e.g. a router <Link>) with button styles instead of a <button>. */
    asChild?: boolean
    /** Shows a spinner in place of the leading icon and disables the button. */
    loading?: boolean
  }

function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className)

  if (asChild) {
    return (
      <Slot.Root data-slot="button" className={classes} {...props}>
        {children}
      </Slot.Root>
    )
  }

  return (
    <button
      data-slot="button"
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <LoaderCircle data-spinner aria-hidden="true" className="motion-safe:animate-spin" />}
      {children}
    </button>
  )
}

export { Button }
