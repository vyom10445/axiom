import { AxiomMark } from '@/components/brand/AxiomMark'
import { useWaking } from '@/hooks/useWaking'

const WAKING = 'Axiom is starting. After a quiet spell this can take a minute.'

/**
 * Shown while the first page's code loads (the router's hydrate fallback).
 * Usually visible for a fraction of a second, so it stays quiet: the mark on
 * the chassis, gently breathing, and a status for assistive technology. When it takes long,
 * it says why.
 */
export function LoadingScreen() {
  const waking = useWaking(true)
  return (
    <div role="status" className="grid min-h-dvh place-content-center justify-items-center gap-6 bg-background px-6 text-center text-foreground">
      <AxiomMark className="size-8 motion-safe:animate-pulse" />
      {waking ? <p className="m-0 max-w-[24rem] type-body text-muted-foreground">{WAKING}</p> : <span className="sr-only">Loading Axiom</span>}
    </div>
  )
}
