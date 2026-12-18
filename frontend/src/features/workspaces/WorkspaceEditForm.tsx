import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@/lib/api-client'
import { DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, updateWorkspace, type Workspace, type WorkspaceChanges } from './api'

type WorkspaceEditFormProps = {
  workspace: Workspace
  onSaved: (updated: Workspace) => void
  onCancel: () => void
}

/**
 * Edits the name and description in place of the page header. Only fields that
 * actually changed are sent (a PATCH), and nothing is sent if nothing changed.
 * Escape cancels.
 */
export function WorkspaceEditForm({ workspace, onSaved, onCancel }: WorkspaceEditFormProps) {
  // Controlled inputs: React state is the single source of truth for what's typed.
  const [name, setName] = useState(workspace.name)
  const [description, setDescription] = useState(workspace.description ?? '')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ field: 'name' | 'form'; message: string } | null>(null)
  const ids = { name: useId(), description: useId(), error: useId() }

  function changes(): WorkspaceChanges {
    const next: WorkspaceChanges = {}
    const newName = name.trim()
    const newDescription = description.trim() || null
    if (newName !== workspace.name) next.name = newName
    if (newDescription !== workspace.description) next.description = newDescription
    return next
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setError({ field: 'name', message: 'A workspace needs a name.' })
      return
    }
    const body = changes()
    if (Object.keys(body).length === 0) {
      onCancel() // nothing changed: no request, just close the form
      return
    }
    setPending(true)
    setError(null)
    try {
      onSaved(await updateWorkspace(workspace.id, body))
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Something went wrong. Try again.'
      // 409 belongs to the name (it's taken); anything else is about the whole form.
      setError({ field: err instanceof ApiError && err.status === 409 ? 'name' : 'form', message })
      setPending(false)
    }
  }

  const nameError = error?.field === 'name'

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !pending) onCancel()
      }}
      aria-label="Edit workspace"
      className="mb-10 grid max-w-reading gap-5"
    >
      <div className="grid gap-1.5">
        <Label htmlFor={ids.name}>Name</Label>
        <Input
          id={ids.name}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
          maxLength={NAME_MAX_LENGTH}
          autoFocus
          autoComplete="off"
          aria-invalid={nameError || undefined}
          aria-describedby={nameError ? ids.error : undefined}
          className="h-10 type-subheading"
        />
        {nameError && (
          <p id={ids.error} role="alert" className="m-0 type-body text-destructive">
            {error.message}
          </p>
        )}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={ids.description}>
          Description <span className="font-normal text-subtle-foreground">optional</span>
        </Label>
        <Textarea
          id={ids.description}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={DESCRIPTION_MAX_LENGTH}
          placeholder="The question, its scope, or what you hope to find"
        />
      </div>

      {error?.field === 'form' && (
        <p role="alert" className="m-0 type-body text-destructive">
          {error.message}
        </p>
      )}

      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" loading={pending}>
          Save changes
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
