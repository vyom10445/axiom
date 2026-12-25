import avif1200 from './app/dashboard-1200.avif'
import webp1200 from './app/dashboard-1200.webp'
import avif2400 from './app/dashboard-2400.avif'

/**
 * The whole app, once: a screenshot of the real dashboard (`/app`, dark, 1200 × 1040 at 2x).
 * Every other window here runs the app's components; the dashboard needs the API, which this
 * page never calls. Take it again when the dashboard or the theme changes. Not on phones,
 * where it would be too small to read: the grid below names the modules there.
 */
export function AppScreen() {
  return (
    <picture className="mb-6 hidden overflow-hidden rounded-lg shadow-float md:block">
      <source type="image/avif" srcSet={`${avif1200} 1200w, ${avif2400} 2400w`} sizes="(min-width: 80rem) 75rem, 94vw" />
      <img
        src={webp1200}
        width={1200}
        height={1040}
        loading="lazy"
        decoding="async"
        alt="Axiom’s dashboard: the ten modules in the sidebar, and a map of how work flows between them. Dashed links are planned, not built."
        className="block h-auto w-full"
      />
    </picture>
  )
}
