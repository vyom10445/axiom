import { cn } from '@/lib/utils'

/**
 * Layout archetype "document": reading and list pages (Library, Intelligence,
 * Gap Intelligence, Workspace, Discovery). Left-aligned, padded, width-limited
 * so prose stays under ~72 characters per line. Wide content (tables, the
 * dashboard) can opt out with `wide`. `centered` is for a page shown without the sidebar.
 *
 * The other archetypes (reader, canvas, console) are specified in
 * docs/DESIGN_SYSTEM.md and get built with the modules that need them.
 */
export function DocumentLayout({ children, wide = false, centered = false }: { children: React.ReactNode; wide?: boolean; centered?: boolean }) {
  return (
    <div className={cn('px-5 py-10 md:px-12 md:py-14', wide ? 'max-w-page' : 'max-w-reading', centered && 'mx-auto w-full')}>{children}</div>
  )
}
