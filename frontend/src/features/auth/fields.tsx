import { CircleAlert, Eye, EyeOff } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useWaking } from '@/hooks/useWaking'

type FieldProps = Omit<React.ComponentProps<'input'>, 'id' | 'value' | 'onChange'> & {
  label: string
  value: string
  onValueChange: (value: string) => void
  /** Shown under the input until there is an error. */
  hint?: string
  error?: React.ReactNode
}

/** A labelled input with its hint or error, linked so a screen reader reads them together. */
export function Field({ label, value, onValueChange, hint, error, type, ...props }: FieldProps) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const password = type === 'password'
  const note = error ?? hint
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          {...props}
          id={id}
          type={password && shown ? 'text' : type}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          // 16px: iOS zooms the page when a smaller input gets focus.
          className={password ? 'h-10 pr-10 text-base' : 'h-10 text-base'}
        />
        {password && (
          <Button variant="ghost" size="icon" type="button" className="absolute top-1 right-1" aria-pressed={shown} aria-label="Show password" onClick={() => setShown((s) => !s)}>
            {shown ? <EyeOff /> : <Eye />}
          </Button>
        )}
      </div>
      {note && (
        <p id={`${id}-note`} className={error ? 'm-0 type-meta text-destructive' : 'm-0 type-meta text-subtle-foreground'}>
          {note}
        </p>
      )}
    </div>
  )
}

/** Says why sending the form takes long, when it does. */
export function WakingNote({ sending }: { sending: boolean }) {
  const waking = useWaking(sending)
  return (
    <p role="status" className="m-0 type-meta text-muted-foreground empty:hidden">
      {waking && 'Axiom is starting. After a quiet spell this can take a minute.'}
    </p>
  )
}

/** Why the form as a whole failed. */
export function FormError({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md border border-destructive/35 bg-destructive/6 p-4 type-body text-foreground">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0">{children}</div>
    </div>
  )
}
