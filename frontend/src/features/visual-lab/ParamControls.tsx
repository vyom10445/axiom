import { Pause, Play, SkipBack, StepBack, StepForward } from 'lucide-react'
import { ChoiceControl, NumberControl, ToggleControl } from '@/components/viz/controls'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { formatParam, fromSlider, LOG_STEPS, normalizeNumber, type ParamValue, toSlider } from './params'
import type { Playback } from './usePlayback'
import { useViz } from './viz-context'

/**
 * The controls for the open visualization's parameters, generated from its specs, in
 * declaration order (or just `only`). Specs with `when` appear only when it holds.
 */
export function ParamControls({ only }: { only?: string[] }) {
  const { specs, values, set: setTyped } = useViz()
  // The specs are generic here, so values are set by name.
  const set = setTyped as (key: string, value: ParamValue) => void
  const keys = only ?? Object.keys(specs)
  const all = values as Record<string, ParamValue>
  return (
    <div className="grid gap-5">
      {keys.map((key) => {
        const spec = specs[key]
        if (!spec || (spec.when && !spec.when(all))) return null
        if (spec.kind === 'number') {
          const value = all[key] as number
          const log = spec.scale === 'log'
          return (
            <NumberControl
              key={key}
              label={spec.label}
              hint={spec.hint}
              unit={spec.unit}
              value={value}
              display={formatParam(spec, value)}
              slider={{ min: log ? 0 : spec.min, max: log ? LOG_STEPS : spec.max, step: log ? 1 : spec.step, position: (v) => toSlider(spec, v), valueAt: (p) => fromSlider(spec, p) }}
              field={{ min: spec.min, max: spec.max, step: log ? 'any' : spec.step }}
              onChange={(v) => set(key, normalizeNumber(spec, v))}
            />
          )
        }
        if (spec.kind === 'choice') return <ChoiceControl key={key} label={spec.label} hint={spec.hint} value={all[key] as string} options={spec.options} onChange={(v) => set(key, v)} />
        return <ToggleControl key={key} label={spec.label} hint={spec.hint} value={all[key] as boolean} onChange={(v) => set(key, v)} />
      })}
    </div>
  )
}

/** Play, step and scrub through a computed sequence. `label(t)` names the position. */
export function PlaybackBar({ playback, label, stepName = 'step' }: { playback: Playback; label: string; stepName?: string }) {
  const { t, last, playing } = playback
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex items-center gap-1">
        <Tooltip label="Back to the start">
          <Button variant="ghost" size="icon-sm" aria-label="Back to the start" onClick={playback.restart} disabled={t === 0}>
            <SkipBack />
          </Button>
        </Tooltip>
        <Tooltip label={`Previous ${stepName}`}>
          <Button variant="ghost" size="icon-sm" aria-label={`Previous ${stepName}`} onClick={() => playback.step(-1)} disabled={t === 0}>
            <StepBack />
          </Button>
        </Tooltip>
        <Button variant="secondary" size="sm" onClick={playing ? playback.pause : playback.play} disabled={last === 0} className="w-20">
          {playing ? <Pause /> : <Play />} {playing ? 'Pause' : 'Play'}
        </Button>
        <Tooltip label={`Next ${stepName}`}>
          <Button variant="ghost" size="icon-sm" aria-label={`Next ${stepName}`} onClick={() => playback.step(1)} disabled={t === last}>
            <StepForward />
          </Button>
        </Tooltip>
      </div>
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={t}
        aria-label={`Show ${stepName}`}
        aria-valuetext={label}
        onChange={(event) => playback.seek(Number(event.target.value))}
        className="h-5 min-w-32 flex-1 cursor-pointer accent-primary"
        disabled={last === 0}
      />
      <span role="status" className="min-w-28 type-meta text-muted-foreground tabular-nums">
        {label}
      </span>
    </div>
  )
}
