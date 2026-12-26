import { Plus, X } from 'lucide-react'
import { useId, useRef } from 'react'
import type { Experience } from '@/app/session-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { addInterests, MAX_INTERESTS, SUGGESTED_INTERESTS } from './interests'

type InterestsFieldProps = {
  value: string[]
  onChange: (value: string[]) => void
  /** Typed but not added yet. The parent holds it, so saving can include it instead of losing it. */
  draft: string
  onDraftChange: (draft: string) => void
}

/** A short list of topics: type and press Enter (or a comma), or pick a suggestion. */
export function InterestsField({ value, onChange, draft, onDraftChange }: InterestsFieldProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const full = value.length >= MAX_INTERESTS
  const suggestions = SUGGESTED_INTERESTS.filter((s) => addInterests(value, s).length > value.length)

  function add(text: string) {
    onChange(addInterests(value, text))
    onDraftChange('')
  }

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor={id}>
          Research interests <span className="font-normal text-subtle-foreground">optional</span>
        </Label>
        <div className="flex gap-2">
          <Input
            ref={input}
            id={id}
            value={draft}
            disabled={full}
            autoComplete="off"
            aria-describedby={`${id}-note`}
            className="h-10 text-base"
            onChange={(event) => (event.target.value.includes(',') ? add(event.target.value) : onDraftChange(event.target.value))}
            onKeyDown={(event) => {
              // Enter would submit the form around this field; with text waiting, it adds instead.
              if (event.key === 'Enter' && draft.trim()) {
                event.preventDefault()
                add(draft)
              }
            }}
          />
          <Button size="lg" type="button" disabled={!draft.trim()} onClick={() => add(draft)}>
            Add
          </Button>
        </div>
        <p id={`${id}-note`} className="m-0 type-meta text-subtle-foreground">
          {full ? `That's the most Axiom keeps (${MAX_INTERESTS}). Remove one to add another.` : 'A topic, a method or a question. Each becomes a one-click search in Discovery.'}
        </p>
      </div>
      {value.length > 0 && (
        <ul aria-label="Your interests" className="m-0 flex list-none flex-wrap gap-2 p-0">
          {value.map((interest) => (
            <li key={interest} className="flex max-w-full items-center gap-1 rounded-sm bg-card py-0.5 pr-0.5 pl-2.5 type-body text-foreground shadow-raised">
              <span className="truncate">{interest}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={`Remove ${interest}`}
                onClick={() => {
                  onChange(value.filter((i) => i !== interest))
                  input.current?.focus() // the button is gone: don't drop the keyboard's place
                }}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!full && suggestions.length > 0 && (
        <div role="group" aria-label="Suggestions" className="flex flex-wrap gap-1.5">
          {suggestions.map((suggestion) => (
            <Button key={suggestion} variant="ghost" type="button" onClick={() => onChange(addInterests(value, suggestion))}>
              <Plus /> {suggestion}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

const EXPERIENCE: { value: Experience | ''; label: string }[] = [
  { value: 'new', label: 'New to it' },
  { value: 'some', label: 'I read some' },
  { value: 'regular', label: 'I read them often' },
  { value: '', label: 'Rather not say' },
]

export function ExperienceField({ value, onChange }: { value: Experience | null; onChange: (value: Experience | null) => void }) {
  return (
    <div className="grid grid-cols-1 justify-items-start gap-1.5">
      <Segmented legend="How used to research papers are you?" name="experience" value={value ?? ''} options={EXPERIENCE} onChange={(v) => onChange((v || null) as Experience | null)} />
      <p className="m-0 type-meta text-subtle-foreground">Only used to suggest where to start.</p>
    </div>
  )
}
