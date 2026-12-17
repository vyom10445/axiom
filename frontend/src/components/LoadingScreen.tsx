import { AxiomMark } from '@/components/brand/AxiomMark'

/**
 * Shown while the first page's code loads (the router's hydrate fallback).
 * Usually visible for a fraction of a second, so it stays quiet: the mark on
 * the chassis, gently breathing, and a status for assistive technology.
 */
export function LoadingScreen() {
  return (
    <div role="status" className="grid min-h-dvh place-items-center bg-background text-foreground">
      <AxiomMark className="size-8 motion-safe:animate-pulse" />
      <span className="sr-only">Loading Axiom</span>
    </div>
  )
}
