import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api-client'
import { deleteWorkspace, type Workspace } from './api'

/**
 * "Delete" button plus its confirmation. The dialog stays open while the request
 * runs, so a failure is shown where the user is looking, not after it closed.
 */
export function DeleteWorkspaceDialog({ workspace, onDeleted }: { workspace: Workspace; onDeleted: () => void }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    setPending(true)
    setError(null)
    try {
      await deleteWorkspace(workspace.id)
      setOpen(false)
      onDeleted()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
      setPending(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return // don't close mid-request
        setOpen(next)
        setError(null)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="destructive">
          <Trash2 /> Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <div>
          <AlertDialogTitle>Delete “{workspace.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The workspace is removed for good. Papers stay in your Research Library; they're only unlinked from this
            workspace.
          </AlertDialogDescription>
        </div>
        {error && (
          <p role="alert" className="m-0 type-body text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="ghost" disabled={pending}>
              Cancel
            </Button>
          </AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: Action would close the dialog before the request finishes. */}
          <Button variant="destructive" onClick={confirm} loading={pending}>
            <Trash2 /> Delete workspace
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
