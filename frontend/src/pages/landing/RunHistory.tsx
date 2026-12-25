import { lazy, useState } from 'react'
import { getModule } from '@/app/modules'
import { cn } from '@/lib/utils'
import { ProductWindow } from './parts'
import { BEST, brightness, differencesFromBest, formatLoss, LEARNING_RATES, OPTIMIZERS, SWEEP, type SweepRun } from './sweep'
import { WhenNear } from './WhenNear'

const RunCurve = lazy(() => import('./RunCurve'))

/**
 * Every run of the experiment by its two changed settings. Drag across them, or walk through
 * with the arrow keys (they are radio buttons). A run that diverged stays: hollow, with its
 * log and its short, steep curve. It moves only when the visitor does, so it needs no pause.
 */
export function RunHistory() {
  const [id, setId] = useState('momentum-0.003')
  const run = SWEEP.find((r) => r.id === id)!
  return (
    <ProductWindow icon={getModule('experiment-lab').icon} title="Run history">
      <fieldset className="m-0 min-w-0 border-0 p-5 select-none md:p-6">
        <legend className="sr-only">Choose a run</legend>
        <div className="grid grid-cols-[4.5rem_repeat(5,minmax(0,1fr))] items-center gap-y-1">
          {OPTIMIZERS.map((optimizer) => (
            <div key={optimizer.id} className="contents">
              <span aria-hidden="true" className="type-meta text-muted-foreground">
                {optimizer.name}
              </span>
              {LEARNING_RATES.map((rate) => {
                const cell = SWEEP.find((r) => r.optimizer === optimizer.id && r.learningRate === rate)!
                return (
                  <label
                    key={rate}
                    // With the button held, each run passed over is chosen: scrubbing.
                    onPointerEnter={(e) => e.buttons === 1 && setId(cell.id)}
                    className="grid h-11 cursor-pointer place-items-center rounded-sm transition-colors hover:bg-accent has-checked:bg-card has-checked:shadow-raised has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
                  >
                    <input type="radio" name="landing-run" className="sr-only" checked={cell.id === id} onChange={() => setId(cell.id)} />
                    <span className="sr-only">
                      {cell.name}: {cell.diverged ? 'diverged' : `final loss ${formatLoss(cell.final_loss!)}`}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn('size-3 rounded-full', cell === BEST ? 'bg-found' : cell.diverged ? 'ring-[1.5px] ring-subtle-foreground ring-inset' : 'bg-foreground')}
                      style={cell.diverged || cell === BEST ? undefined : { opacity: brightness(cell) }}
                    />
                  </label>
                )
              })}
            </div>
          ))}
          <span aria-hidden="true" className="pt-1 type-meta text-subtle-foreground">
            Rate
          </span>
          {LEARNING_RATES.map((rate) => (
            <span key={rate} aria-hidden="true" className="pt-1 text-center type-meta text-subtle-foreground">
              {rate}
            </span>
          ))}
        </div>
      </fieldset>

      <div className="grid content-start gap-4 border-t border-border p-5 md:p-6">
        <div role="status" className="grid gap-1">
          <div className="items-baseline justify-between gap-x-4 sm:flex">
            <h3 className="m-0 type-heading text-foreground">{run.name}</h3>
            <p className={cn('m-0 type-body', run === BEST ? 'text-found' : 'text-muted-foreground')}>
              {run.diverged ? 'Diverged, no final value' : `${run === BEST ? 'Best recorded, ' : ''}final loss ${formatLoss(run.final_loss!)}`}
            </p>
          </div>
          <Changed run={run} />
        </div>
        {/* Its tallest state, so choosing another run doesn't move the page. */}
        <WhenNear className="min-h-[12.5rem] [&_details]:hidden">
          <RunCurve run={run} />
        </WhenNear>
        <pre className="m-0 min-h-25 rounded-sm sm:min-h-15 bg-muted px-3 py-2.5 font-mono text-xs/relaxed whitespace-pre-wrap text-muted-foreground">{run.log.join('\n')}</pre>
      </div>
    </ProductWindow>
  )
}

/** What is different from the best run, found the way the app's comparison finds it. */
function Changed({ run }: { run: SweepRun }) {
  const rows = differencesFromBest(run)
  return (
    <p className="m-0 min-h-10 type-body sm:min-h-5 text-subtle-foreground">
      {rows.length === 0
        ? 'The run the others are compared with.'
        : rows.map((row, i) => (
            <span key={row.name}>
              {i > 0 && ', '}
              <span className="font-mono text-foreground">
                {row.name} {String(row.values[0])}
              </span>{' '}
              (best: {String(row.values[1])})
            </span>
          ))}
    </p>
  )
}
