import { FolderOpen, Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'
import { useToast } from '@/components/feedback/toast-context'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Tooltip } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api-client'
import { addToWorkspace, removeFromWorkspace, type Paper, type WorkspaceOption } from './api'

/**
 * The workspaces a paper is in, with remove buttons, and a choice to add it to
 * another. Each change is one request whose response (the updated paper)
 * replaces the page's copy: what's shown is what the server stored.
 */
export function PaperWorkspaces({ paper, workspaces, onChange }: { paper: Paper; workspaces: readonly WorkspaceOption[] | null; onChange: (p: Paper) => void }) {
  const toast = useToast()
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState<string | null>(null) // the workspace id being added or removed
  const selectId = useId()
  const names = new Map(workspaces?.map((w) => [w.id, w.name]))
  const available = workspaces?.filter((w) => !paper.workspace_ids.includes(w.id)) ?? []

  async function change(workspaceId: string, action: 'add' | 'remove') {
    setBusy(workspaceId)
    const name = names.get(workspaceId) ?? 'the workspace'
    try {
      onChange(await (action === 'add' ? addToWorkspace : removeFromWorkspace)(paper.id, workspaceId))
      if (action === 'add') setChoice('')
      toast({ title: action === 'add' ? `Added to ${name}` : `Removed from ${name}`, description: paper.title, tone: 'success' })
    } catch (error) {
      toast({
        title: action === 'add' ? `Couldn't add to ${name}` : `Couldn't remove from ${name}`,
        description: error instanceof ApiError ? error.message : undefined,
        tone: 'danger',
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="grid gap-2">
      {paper.workspace_ids.length === 0 ? (
        <span className="text-subtle-foreground">Not in a workspace</span>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0">
          {paper.workspace_ids.map((id) => (
            <li key={id} className="inline-flex items-center gap-0.5">
              <Link to={`/workspace/${id}`} className="inline-flex items-center gap-1 rounded-xs text-primary no-underline hover:underline">
                <FolderOpen aria-hidden="true" className="size-3.5" />
                {names.get(id) ?? 'Open workspace'}
              </Link>
              <Tooltip label="Remove from workspace">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove from ${names.get(id) ?? 'workspace'}`}
                  onClick={() => change(id, 'remove')}
                  loading={busy === id}
                  className="size-6"
                >
                  <X />
                </Button>
              </Tooltip>
            </li>
          ))}
        </ul>
      )}
      {available.length > 0 && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (choice) void change(choice, 'add')
          }}
        >
          <label htmlFor={selectId} className="sr-only">
            Workspace to add this paper to
          </label>
          <NativeSelect id={selectId} value={choice} onChange={(e) => setChoice(e.target.value)} className="w-56 max-w-full">
            <option value="">Choose a workspace</option>
            {available.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </NativeSelect>
          <Button type="submit" size="sm" disabled={!choice} loading={busy !== null && busy === choice}>
            <Plus /> Add
          </Button>
        </form>
      )}
    </div>
  )
}
