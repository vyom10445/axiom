import { FolderPlus } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { STAGE_STYLES } from '@/app/modules'
import { useToast } from '@/components/feedback/toast-context'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { createWorkspace, DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, type Workspace } from './api'

/**
 * Create a workspace in place, at the top of the list: name it and press Enter.
 * A description field opens once a name is typed. The new workspace is handed to
 * `onCreated` (the server's response, with its real id and timestamps) and focus
 * stays here, ready for the next one.
 */
export function WorkspaceComposer({ onCreated, autoFocus }: { onCreated: (w: Workspace) => void; autoFocus?: boolean }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const ids = { name: useId(), description: useId(), error: useId() }

  // `autoFocus` on the <input> would only apply when it first mounts, and the list
  // is still loading then. Focus when the prop turns true (the list came back empty).
  useEffect(() => {
    if (autoFocus) nameRef.current?.focus()
  }, [autoFocus])

  const trimmed = name.trim()
  const expanded = name.length > 0 || description.length > 0

  async function submit(event?: React.FormEvent) {
    event?.preventDefault()
    if (!trimmed || pending) return
    setPending(true)
    setError(null)
    try {
      const workspace = await createWorkspace({ name: trimmed, description: description.trim() || null })
      onCreated(workspace)
      toast({ title: 'Workspace created', description: workspace.name, tone: 'success' })
      setName('')
      setDescription('')
      nameRef.current?.focus()
    } catch (err) {
      // 409 = this user already has a workspace with that name; the server's message says so.
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      aria-label="Create a workspace"
      className={cn(
        'rounded-md bg-card shadow-raised transition-shadow duration-150',
        'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
        error && 'focus-within:outline-destructive',
      )}
    >
      <div className="flex items-center gap-3 py-2 pr-2 pl-4">
        <FolderPlus aria-hidden="true" className={cn('size-5 shrink-0', STAGE_STYLES.orchestrate.text)} />
        <label htmlFor={ids.name} className="sr-only">
          Workspace name
        </label>
        <input
          ref={nameRef}
          id={ids.name}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
          maxLength={NAME_MAX_LENGTH}
          autoComplete="off"
          placeholder="Name a new workspace"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? ids.error : undefined}
          // w-0 + flex-1: drop the input's built-in ~20-character width from the row's
          // minimum size, or the composer can't shrink on narrow screens.
          className="h-10 w-0 min-w-0 flex-1 bg-transparent type-lead text-foreground placeholder:text-subtle-foreground focus-visible:outline-none"
        />
        <Button type="submit" variant="primary" disabled={!trimmed} loading={pending}>
          Create workspace
        </Button>
      </div>

      {expanded && (
        <div className="grid gap-1.5 border-t border-border px-4 pt-3 pb-4 motion-safe:animate-[pop-in_160ms_var(--ease-out)]">
          <Label htmlFor={ids.description}>
            Description <span className="font-normal text-subtle-foreground">optional</span>
          </Label>
          <Textarea
            id={ids.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit()
            }}
            maxLength={DESCRIPTION_MAX_LENGTH}
            placeholder="The question, its scope, or what you hope to find"
            className="min-h-16"
          />
          <p className="m-0 type-meta font-normal text-subtle-foreground">Press Enter in the name, or Ctrl Enter here, to create.</p>
        </div>
      )}

      {error && (
        <p id={ids.error} role="alert" className="m-0 border-t border-destructive/30 px-4 py-2.5 type-body text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
