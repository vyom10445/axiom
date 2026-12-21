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
import { deletePaper, type Paper } from './api'

/**
 * "Delete" plus its confirmation (the pattern of DeleteWorkspaceDialog). The
 * dialog stays open while the request runs, so a failure shows where the user is looking.
 */
export function DeletePaperDialog({ paper, onDeleted }: { paper: Paper; onDeleted: () => void }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const workspaces = paper.workspace_ids.length

  async function confirm() {
    setPending(true)
    setError(null)
    try {
      await deletePaper(paper.id)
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
          <AlertDialogTitle>Delete “{paper.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The paper is removed from your Library for good: its details, its extracted text and the stored PDF
            {workspaces > 0 && `, and it leaves the ${workspaces === 1 ? 'workspace' : `${workspaces} workspaces`} it's in`}. This can't be undone.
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
            <Trash2 /> Delete paper
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
