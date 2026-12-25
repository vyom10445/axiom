import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** One idea of the page: the shared width and the space around it. `bleed` is for backgrounds and art. */
export function Section({ labelledBy, id, bleed, className, children }: { labelledBy: string; id?: string; bleed?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className="relative scroll-mt-16">
      {bleed}
      <div className={cn('relative mx-auto w-full max-w-gallery px-5 py-section md:px-10', className)}>{children}</div>
    </section>
  )
}

/** A two-tone heading: the claim in full ink, what it means in grey, at one size. */
export function Title({ id, children, rest, className }: { id: string; children: React.ReactNode; rest?: string; className?: string }) {
  return (
    <h2 id={id} className={cn('m-0 max-w-[34ch] type-gallery-title text-foreground', className)}>
      {children}
      {rest && <span className="block text-subtle-foreground"> {rest}</span>}
    </h2>
  )
}

/** The caption of a painting, like the plate beside it on a wall. */
export function Plate({ number, children, className }: { number: string; children: React.ReactNode; className?: string }) {
  return (
    <p className={cn('m-0 flex gap-4 type-plate text-subtle-foreground', className)}>
      <span className="shrink-0">Pl. {number}</span>
      <span>{children}</span>
    </p>
  )
}

/** A window onto the real app: inside it the app's own colors apply, not the gallery's. */
export function ProductWindow({ icon: Icon, title, action, className, children }: { icon: LucideIcon; title: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div data-surface="product" className={cn('overflow-hidden rounded-lg bg-sheet text-foreground shadow-float', className)}>
      <div className="flex h-11 items-center justify-between gap-4 border-b border-border pr-2 pl-4">
        <p className="m-0 flex items-center gap-2 type-meta text-muted-foreground [&_svg]:size-3.5">
          <Icon aria-hidden="true" />
          {title}
        </p>
        {action}
      </div>
      {children}
    </div>
  )
}
