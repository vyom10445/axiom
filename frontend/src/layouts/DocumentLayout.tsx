import { cn } from '@/lib/utils'

/**
 * Layout archetype "document": reading and list pages (Library, Intelligence,
 * Gap Intelligence, Workspace, Discovery). Left-aligned, padded, width-limited
 * so prose stays under ~72 characters per line. Wide content (tables) can opt out
 * with `wide`.
 *
 * The other archetypes (reader, canvas, console) are specified in
 * docs/DESIGN_SYSTEM.md and get built with the modules that need them.
 */
export function DocumentLayout({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn('px-5 py-8 md:px-10 md:py-12', wide ? 'max-w-page' : 'max-w-reading')}>{children}</div>
  )
}
