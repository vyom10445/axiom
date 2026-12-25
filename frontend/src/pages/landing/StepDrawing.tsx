import { cn } from '@/lib/utils'
import { BEST, SWEEP } from './sweep'

const LINE = 'fill-none stroke-input'
const LIT = 'fill-none stroke-foreground'

/** What each stage does, drawn from the numbers written under it. Pictures only: the text says the same. */
const STEP_DRAWINGS: Record<string, React.ReactNode> = {
  // Four papers; the one named below is lit.
  collect: [0, 1, 2, 3].map((i) => (
    <g key={i} transform={`translate(${i * 40 + 0.5} ${i === 3 ? 6.5 : 14.5})`}>
      <path d="M0 0h20l10 10v36H0z" className={i === 3 ? LIT : LINE} />
      <path d="M20 0v10h10" className={i === 3 ? LIT : LINE} />
    </g>
  )),
  // One page, and the line of it that the answer came from.
  understand: (
    <>
      <path d="M0.5 0.5h52v66h-52z" className={LINE} />
      {[10, 18, 26, 34, 42, 50, 58].map((y) => (
        <path key={y} d={`M8 ${y}.5h${y === 58 ? 20 : 37}`} className={y === 34 ? LIT : LINE} />
      ))}
      <path d="M50 34.5h60" className={LIT} />
      <circle cx="113" cy="34.5" r="3" className="fill-foreground" />
    </>
  ),
  // The fifteen runs: a row per optimizer, a column per learning rate.
  create: SWEEP.map((run, i) => (
    <circle
      key={run.id}
      cx={4 + (i % 5) * 26}
      cy={10 + Math.floor(i / 5) * 24}
      r={run.diverged ? 3.5 : 4}
      className={run === BEST ? 'fill-found' : run.diverged ? 'fill-none stroke-subtle-foreground' : 'fill-muted-foreground'}
    />
  )),
  // Four papers become one text.
  orchestrate: (
    <>
      {[4, 24, 44, 64].map((y) => (
        <g key={y}>
          <circle cx="4" cy={y} r="3" className="fill-muted-foreground" />
          <path d={`M10 ${y}C60 ${y} 60 34 104 34`} className={LINE} />
        </g>
      ))}
      <path d="M108 34h44" className={LIT} />
      <circle cx="106" cy="34" r="3" className="fill-foreground" />
    </>
  ),
}

export function StepDrawing({ stage, className }: { stage: string; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 68" className={cn('h-17 w-40 overflow-visible', className)}>
      {STEP_DRAWINGS[stage]}
    </svg>
  )
}
