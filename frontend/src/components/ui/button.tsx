import { cva, type VariantProps } from 'class-variance-authority'
import { LoaderCircle } from 'lucide-react'
import { Slot } from 'radix-ui'
import * as React from 'react'
import { cn } from '@/lib/utils'

// Source from shadcn/ui (radix-nova), restyled for Axiom's tokens.
// Secondary buttons sit on the raised plane (white with a hairline shadow).
// States: hover (a step darker), active (pressed), focus-visible
// (global 2px signal outline from index.css), disabled (dimmed, no hover), loading.
const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap select-none',
    'rounded-sm border border-transparent font-medium',
    'transition-[background-color,color,box-shadow,border-color,scale] duration-150',
    // Press feedback: a slight give, like a physical key.
    'enabled:active:scale-[0.97] [a&]:active:scale-[0.97]',
    'disabled:cursor-not-allowed disabled:opacity-50',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
    // While loading, the spinner replaces any icon passed as a child.
    'aria-busy:[&>svg:not([data-spinner])]:hidden',
  ],
  {
    variants: {
      variant: {
        /** The one main action in a view. Use at most one per region. */
        primary:
          'bg-primary font-semibold text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_1px_2px_rgb(0_0_0/0.25)] enabled:hover:bg-primary-hover enabled:active:bg-primary-pressed [a&]:hover:bg-primary-hover',
        /** Ordinary actions. */
        secondary:
          'bg-card text-secondary-foreground shadow-raised enabled:hover:bg-card-hover enabled:hover:shadow-raised-hover [a&]:hover:bg-card-hover [a&]:hover:shadow-raised-hover',
        /** Actions that need a visible boundary on busy surfaces (toolbars, canvases). */
        outline: 'border-input bg-transparent text-foreground enabled:hover:bg-accent enabled:active:bg-pressed [a&]:hover:bg-accent',
        /** Low-emphasis actions: toolbars, icon buttons, inline controls. */
        ghost: 'bg-transparent text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground enabled:active:bg-pressed [a&]:hover:bg-accent [a&]:hover:text-foreground',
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
        /** Public pages only. */
        xl: 'h-12 px-5 text-base [&_svg]:size-4.5',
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
