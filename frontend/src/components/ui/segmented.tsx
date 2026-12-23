import { cn } from '@/lib/utils'

export type SegmentedOption = { value: string; label: string; title?: string }

/**
 * A choice of one among a few, drawn as a segmented control: native radios (so arrow
 * keys, form semantics and screen readers work as usual) inside labels on a muted track.
 * The chosen option lifts onto the raised plane. Used by Research Discovery and Research
 * Gap Intelligence.
 */
export function Segmented({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string
  name: string
  value: string
  options: SegmentedOption[]
  onChange: (value: string) => void
}) {
  return (
    <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 type-meta text-subtle-foreground">{legend}</legend>
      <div className="flex flex-wrap gap-0.5 rounded-sm bg-muted p-0.5">
        {options.map((option) => (
          <label
            key={option.value}
            title={option.title}
            className={cn(
              'relative cursor-pointer rounded-xs px-2.5 py-1 type-body transition-colors duration-150',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring',
              value === option.value ? 'bg-card font-semibold text-foreground shadow-raised' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
