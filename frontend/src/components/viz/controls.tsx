import { useId, useState } from 'react'
import { Segmented } from '@/components/ui/segmented'
import { cn } from '@/lib/utils'

/**
 * A number set with a slider and an exact field together: drag for feel, type for an exact
 * value. The slider can run on a different scale from the value (a log slider runs through
 * exponents), so it takes `position` / `valueAt` to convert. Every change goes through
 * `onChange`, which the owner validates.
 */
export function NumberControl({
  label,
  value,
  display,
  hint,
  unit,
  slider,
  field,
  onChange,
}: {
  label: string
  value: number
  /** The value as text, as it should read. */
  display: string
  hint?: string
  unit?: string
  slider: { min: number; max: number; step: number; position: (value: number) => number; valueAt: (position: number) => number }
  field: { min: number; max: number; step: number | 'any' }
  onChange: (value: number) => void
}) {
  const id = useId()
  // The field shows what's being typed until it's committed (Enter or leaving the field).
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft !== null && draft.trim() !== '' && Number.isFinite(Number(draft))) onChange(Number(draft))
    setDraft(null)
  }
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={`${id}-slider`} className="type-subheading text-foreground">
          {label}
        </label>
        <span className="flex items-baseline gap-1">
          <input
            aria-label={`${label}, exact value`}
            type="number"
            inputMode="decimal"
            min={field.min}
            max={field.max}
            step={field.step}
            value={draft ?? display}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit()
              if (event.key === 'Escape') setDraft(null)
            }}
            className="h-7 w-20 rounded-xs border border-input bg-sheet px-1.5 text-right type-body text-foreground tabular-nums [appearance:textfield] focus-visible:outline-offset-0"
          />
          {unit && <span className="type-meta text-subtle-foreground">{unit}</span>}
        </span>
      </div>
      <input
        id={`${id}-slider`}
        type="range"
        min={slider.min}
        max={slider.max}
        step={slider.step}
        value={slider.position(value)}
        aria-valuetext={`${display}${unit ? ` ${unit}` : ''}`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(slider.valueAt(Number(event.target.value)))}
        className="h-5 w-full cursor-pointer accent-primary"
      />
      {hint && (
        <p id={`${id}-hint`} className="m-0 type-meta text-subtle-foreground">
          {hint}
        </p>
      )}
    </div>
  )
}

export function ChoiceControl({ label, value, options, hint, onChange }: { label: string; value: string; options: readonly { value: string; label: string }[]; hint?: string; onChange: (value: string) => void }) {
  const name = useId()
  return (
    <div className="grid gap-1">
      <Segmented legend={label} name={name} value={value} options={[...options]} onChange={onChange} />
      {hint && <p className="m-0 type-meta text-subtle-foreground">{hint}</p>}
    </div>
  )
}

/** On / off, as a native checkbox (keyboard and screen readers behave as usual). */
export function ToggleControl({ label, value, hint, onChange }: { label: string; value: boolean; hint?: string; onChange: (value: boolean) => void }) {
  const id = useId()
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5">
        <input id={id} type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} className="size-4 shrink-0 cursor-pointer accent-primary" />
        <span className="type-subheading text-foreground">{label}</span>
      </label>
      {hint && <p className="m-0 pl-6.5 type-meta text-subtle-foreground">{hint}</p>}
    </div>
  )
}

/** Live values, as a definition list: the numbers the picture is drawn from. */
export function Readout({ items, className }: { items: { label: string; value: React.ReactNode; tone?: 'default' | 'success' | 'warning' | 'danger' }[]; className?: string }) {
  return (
    <dl className={cn('m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5', className)}>
      {items.map((item) => (
        <div key={item.label} className="contents">
          <dt className="type-meta text-subtle-foreground">{item.label}</dt>
          <dd
            className={cn(
              'm-0 text-right type-body tabular-nums',
              item.tone === 'success' ? 'text-success' : item.tone === 'warning' ? 'text-warning' : item.tone === 'danger' ? 'text-destructive' : 'text-foreground',
            )}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** A titled block of explanation in the inspector. */
export function Explanation({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      <h3 className="m-0 type-subheading text-foreground">{title}</h3>
      <div className="grid gap-2 type-body text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground">{children}</div>
    </section>
  )
}
