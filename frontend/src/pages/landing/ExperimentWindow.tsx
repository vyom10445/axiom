import { Cpu, Pause, Play } from 'lucide-react'
import { useRef } from 'react'
import { getModule } from '@/app/modules'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { BarList } from '@/components/viz/BarList'
import { NumbersTable } from '@/components/viz/NumbersTable'
import { StatusMark } from '@/features/experiment-lab/StatusMark'
import { cn } from '@/lib/utils'
import { type ExperimentSnapshot, setPaused, useExperiment, usePlayWhileVisible } from './experiment-store'
import { ProductWindow } from './parts'
import { BEST, DIVERGED, FINISHED, formatLoss, FRONT_RUNNERS, LANDING_ORDER, SWEEP, type SweepRun } from './sweep'
import { NOTE, QUESTION } from './timeline'

const WORST = FINISHED[FINISHED.length - 1].final_loss!

/**
 * An experiment from question to note, on a loop: the researcher's side on the left, what
 * Axiom does about it on the right. It replays the recorded runs in the Experiment Lab's own
 * controls. Everything has its full size from the start, so nothing on the page moves.
 *
 * The moving part is a picture: hidden from assistive technology and out of the tab order.
 * The sentence before it and the table after it say the same, standing still.
 */
export function ExperimentWindow() {
  const ref = useRef<HTMLDivElement>(null)
  const now = useExperiment()
  usePlayWhileVisible(ref)
  return (
    <div ref={ref} data-experiment={now.state}>
      <ProductWindow
        icon={getModule('experiment-lab').icon}
        title="Experiment Lab"
        action={
          <Button size="sm" variant="ghost" className="w-20" aria-label={now.paused ? 'Play the demo' : 'Pause the demo'} onClick={() => setPaused(!now.paused)}>
            {now.paused ? <Play /> : <Pause />}
            {now.paused ? 'Play' : 'Pause'}
          </Button>
        }
      >
        <p className="sr-only">
          A looping replay. The researcher writes a hypothesis: “{QUESTION}” and queues {SWEEP.length} runs. {FINISHED.length} finish and {DIVERGED.length} diverge.
          Axiom marks {BEST.name} as the best recorded, and the researcher adds a note: “{NOTE}”
        </p>
        <div inert aria-hidden="true" className={cn('grid transition-opacity duration-300 lg:grid-cols-[18rem_15rem_minmax(0,1fr)] xl:grid-cols-[21rem_17rem_minmax(0,1fr)]', now.clearing && 'opacity-0')}>
          <Researcher now={now} />
          <Ledger now={now} />
          <Results now={now} />
        </div>
        <div className="border-t border-border px-5 py-3 md:px-6">
          <NumbersTable
            caption="The fifteen recorded runs"
            summary="Show all fifteen results"
            columns={['Run', 'final_loss']}
            rows={SWEEP.map((r) => [r.name, r.final_loss === null ? 'Diverged, no final value' : formatLoss(r.final_loss)])}
          />
        </div>
      </ProductWindow>
    </div>
  )
}

const field = 'field-sizing-fixed min-h-0 resize-none'

/** The cause: a question, the settings to try, and later the conclusion. All typed by a person. */
function Researcher({ now }: { now: ExperimentSnapshot }) {
  // The settings of the run being queued; the first run's until then.
  const setting = SWEEP[Math.max(0, now.queued - 1)]
  const found = now.state === 'found'
  return (
    <div className="grid content-start gap-5 border-border p-5 max-lg:border-b md:p-6 lg:content-between lg:border-r">
      <div className="grid gap-1.5">
        <Label>Hypothesis</Label>
        <Textarea readOnly className={cn(field, 'h-23 sm:h-17 lg:h-34')} value={typing(QUESTION, now.question)} />
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
        <div className="grid gap-1.5">
          <Label className="font-mono">optimizer</Label>
          <NativeSelect value={setting.optimizer} onChange={() => {}}>
            <option>{setting.optimizer}</option>
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label className="font-mono">learning_rate</Label>
          <Input readOnly className="font-mono tabular-nums" value={setting.learningRate} />
        </div>
        <Button variant="primary" className={cn('col-span-2 justify-self-start', now.pressed && 'scale-[0.95] bg-primary-pressed')}>
          <Cpu /> Queue the run
        </Button>
      </div>
      <div className="grid gap-1.5">
        <Label>{found ? `Notes on ${BEST.name}` : 'Notes'}</Label>
        <Textarea readOnly className={cn(field, 'h-17 sm:h-11 lg:h-34', now.note > 0 && now.note < NOTE.length && 'border-ring')} value={typing(NOTE, now.note)} />
      </div>
    </div>
  )
}

/** The text so far, with a caret while it is being typed. */
const typing = (text: string, length: number) => text.slice(0, length) + (length > 0 && length < text.length ? '|' : '')

/** The runs, in the order they were queued. On phones the results alone tell the story. */
function Ledger({ now }: { now: ExperimentSnapshot }) {
  return (
    <div className="border-r border-border max-lg:hidden">
      <p className="m-0 px-4 pt-5 pb-2 type-meta text-subtle-foreground">{now.queued === 0 ? 'No runs yet' : `${now.landed} of ${SWEEP.length} runs done`}</p>
      <ol role="list" className="m-0 grid list-none px-2 pb-3">
        {SWEEP.map((run, i) => (
          <li key={run.id} className="h-8.5 border-b border-border/60 last:border-0">
            {i < now.queued && <LedgerRow run={run} status={i < now.landed ? 'completed' : i === now.landed ? 'running' : 'queued'} now={now} />}
          </li>
        ))}
      </ol>
    </div>
  )
}

function LedgerRow({ run, status, now }: { run: SweepRun; status: 'queued' | 'running' | 'completed'; now: ExperimentSnapshot }) {
  const best = now.state === 'found' && run === BEST
  // While the results are compared, only the best run of each optimizer stays bright.
  const quiet = run.diverged ? status === 'completed' : now.state === 'converging' && !FRONT_RUNNERS.includes(run)
  return (
    <div className={cn('flex h-full items-center gap-2.5 rounded-sm px-2 type-body lands transition-colors duration-300', best && 'bg-card shadow-raised')}>
      <span className={cn('min-w-0 flex-1 truncate transition-colors duration-300', quiet ? 'text-subtle-foreground' : 'text-foreground', best && 'font-semibold')}>{run.name}</span>
      {status === 'completed' ? (
        <span className="flex items-center gap-2 type-meta text-subtle-foreground lands">
          {run.final_loss === null ? 'diverged' : formatLoss(run.final_loss)}
          <Dot run={run} best={best} />
        </span>
      ) : (
        <StatusMark status={status} />
      )}
    </div>
  )
}

/** A run as a mark: solid, hollow when it diverged, verdigris when it is the best recorded. */
export function Dot({ run, best }: { run: SweepRun; best: boolean }) {
  return <span className={cn('size-2 shrink-0 rounded-full transition-colors duration-300', best ? 'bg-found' : run.diverged ? 'ring-1 ring-subtle-foreground ring-inset' : 'bg-muted-foreground')} />
}

/** A run on the chart, where its bead lands. */
function Point({ run, best, shown }: { run: SweepRun; best: boolean; shown: boolean }) {
  return (
    <span data-run-point={run.id} className={cn('flex rounded-full bg-sheet', !shown && 'opacity-0')}>
      <Dot run={run} best={best} />
    </span>
  )
}

/** The effect: each result lands on the chart, or in the line of runs that have none. */
function Results({ now }: { now: ExperimentSnapshot }) {
  const landed = SWEEP.slice(0, now.landed)
  const found = now.state === 'found'
  const converging = now.state === 'converging'
  // While beads are on their way here from the instrument, a run shows once its bead is home.
  const home = (run: SweepRun) => now.arrived === null || LANDING_ORDER.indexOf(run) < now.arrived
  const best = found && home(BEST)
  const chart = (runs: SweepRun[], points = true) => (
    <BarList
      title="final_loss of each run that reached the end"
      valueLabel="final_loss"
      max={WORST}
      format={formatLoss}
      bars={runs.filter((r) => !r.diverged).map((r) => ({ id: r.id, label: r.name, value: r.final_loss!, emphasis: best && r === BEST, quiet: !home(r) || (converging && !FRONT_RUNNERS.includes(r)), mark: points && <Point run={r} best={best && r === BEST} shown={home(r)} /> }))}
    />
  )
  return (
    <div className="grid min-w-0 content-start gap-4 p-5 md:p-6 [&_details]:hidden">
      <div>
        <p className="m-0 font-mono text-sm text-foreground">final_loss</p>
        <p className="mt-1 mb-0 flex flex-wrap items-center gap-x-2 type-meta text-subtle-foreground">
          Lower is better.
          <span className={cn('flex items-center gap-1.5 text-found', best ? 'lands' : 'invisible')}>
            <Dot run={BEST} best />
            Best recorded: {BEST.name} ({formatLoss(BEST.final_loss!)})
          </span>
        </p>
      </div>
      {/* Under the results, the empty rows still to be filled: they hold the chart's full size. */}
      <div data-run-chart className="grid *:[grid-area:1/1] lg:[&_ol]:gap-5">
        <div className="[&_li]:shadow-[0_1px_0_var(--border)] [&_li>*]:invisible">{chart(SWEEP, false)}</div>
        <div className="[&_li]:lands">{chart(landed)}</div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 type-meta text-subtle-foreground">
        <span className={cn('basis-full', !landed.some((r) => r.diverged) && 'invisible')}>Diverged, no final value</span>
        {DIVERGED.map((run) => (
          <span key={run.id} className={cn('flex items-center gap-1.5', landed.includes(run) ? 'lands' : 'invisible')}>
            <Point run={run} best={false} shown={home(run)} />
            {run.name}
          </span>
        ))}
      </div>
    </div>
  )
}
