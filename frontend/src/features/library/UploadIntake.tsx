import { FileText, FileUp, RotateCw, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { STAGE_STYLES } from '@/app/modules'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Tooltip } from '@/components/ui/tooltip'
import { fileSize } from '@/lib/format'
import { cn } from '@/lib/utils'
import { MAX_UPLOAD_BYTES, type WorkspaceOption } from './api'
import type { UploadItem, useUploadQueue } from './useUploadQueue'

type UploadIntakeProps = {
  queue: ReturnType<typeof useUploadQueue>
  /** null while loading or if they couldn't be loaded: the workspace choice is then hidden. */
  workspaces: readonly WorkspaceOption[] | null
  /** Preselected workspace (the one the Library is filtered by), if any. */
  initialWorkspaceId?: string | null
}

/** Does this drag carry files (rather than text or a link from the page)? */
function carriesFiles(event: React.DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes('Files')
}

/**
 * Where papers enter the Library: drop PDFs on it or choose them, optionally
 * into a workspace. Files waiting or uploading are listed inside it with their
 * progress; once uploaded they move to the catalogue below, where their text
 * extraction continues to report. Like the workspace composer, this is the
 * module's one bold element, on the raised plane at the top of the page.
 */
export function UploadIntake({ queue, workspaces, initialWorkspaceId = null }: UploadIntakeProps) {
  const [dragging, setDragging] = useState(false)
  const [workspaceId, setWorkspaceId] = useState<string | null>(initialWorkspaceId)
  const input = useRef<HTMLInputElement>(null)
  const ids = { hint: useId(), workspace: useId() }

  function addFiles(files: FileList | null) {
    if (files && files.length > 0) queue.add(files, workspaceId)
  }

  return (
    <section
      aria-label="Add papers"
      onDragEnter={(e) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragOver={(e) => {
        if (!carriesFiles(e)) return
        e.preventDefault() // required, or the browser won't allow a drop here
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(e) => {
        // dragleave also fires when moving onto a child; only reset when leaving the section.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        addFiles(e.dataTransfer.files)
      }}
      className={cn(
        'rounded-md bg-card shadow-raised transition-[box-shadow,outline-color] duration-150',
        'outline-2 outline-offset-2 outline-transparent',
        dragging && 'outline-primary',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 md:px-5">
        <span
          aria-hidden="true"
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-md transition-colors duration-150 [&_svg]:size-5',
            dragging ? 'bg-primary/14 text-primary' : cn(STAGE_STYLES.collect.tint, STAGE_STYLES.collect.text),
          )}
        >
          <FileUp />
        </span>
        <div className="min-w-0 flex-1 basis-60">
          <p className="m-0 type-subheading text-foreground">{dragging ? 'Drop to add these files' : 'Drop PDFs here to add them'}</p>
          <p id={ids.hint} className="m-0 mt-0.5 type-body text-muted-foreground">
            Up to {fileSize(MAX_UPLOAD_BYTES)} each. Text, title and other details are read from each file once it's uploaded. AI features send a paper's text to Google's Gemini, so don't add confidential papers.
          </p>
        </div>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            addFiles(e.target.files)
            e.target.value = '' // so choosing the same file again fires change again
          }}
        />
        <Button variant="primary" onClick={() => input.current?.click()} aria-describedby={ids.hint}>
          <FileUp /> Choose PDFs
        </Button>
      </div>

      {workspaces && workspaces.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-4 py-3 md:px-5">
          <label htmlFor={ids.workspace} className="type-meta text-muted-foreground">
            Also add to
          </label>
          <NativeSelect
            id={ids.workspace}
            value={workspaceId ?? ''}
            onChange={(e) => setWorkspaceId(e.target.value || null)}
            className="w-64 max-w-full"
          >
            <option value="">No workspace</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      {queue.items.length > 0 && (
        <ul aria-label="Uploads" className="m-0 list-none divide-y divide-border border-t border-border p-0">
          {queue.items.map((item) => (
            <UploadRow key={item.key} item={item} queue={queue} />
          ))}
        </ul>
      )}
    </section>
  )
}

function UploadRow({ item, queue }: { item: UploadItem; queue: UploadIntakeProps['queue'] }) {
  const percent = item.total > 0 ? Math.min(100, Math.round((item.loaded / item.total) * 100)) : 0
  const sent = Math.min(item.loaded, item.file.size)

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 md:px-5">
      <FileText aria-hidden="true" className={cn('size-4', item.state === 'failed' ? 'text-destructive' : 'text-subtle-foreground')} />
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-4">
          <span className="truncate type-body text-foreground">{item.file.name}</span>
          <span className="type-meta whitespace-nowrap text-subtle-foreground">
            {item.state === 'queued' && 'Waiting'}
            {item.state === 'uploading' && (percent < 100 ? `${fileSize(sent)} of ${fileSize(item.file.size)}` : 'Saving')}
            {item.state === 'failed' && fileSize(item.file.size)}
          </span>
        </div>
        {item.state === 'uploading' && (
          <div
            role="progressbar"
            aria-label={`Uploading ${item.file.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="mt-2 h-1 overflow-hidden rounded-full bg-muted"
          >
            <div className={cn('h-full rounded-full transition-[width] duration-150', STAGE_STYLES.collect.bg)} style={{ width: `${percent}%` }} />
          </div>
        )}
        {item.state === 'failed' && (
          <p role="alert" className="m-0 mt-0.5 type-body text-destructive">
            {item.error}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1">
        {item.state === 'failed' && item.retryable && (
          <Tooltip label="Try again">
            <Button variant="ghost" size="icon-sm" aria-label={`Try uploading ${item.file.name} again`} onClick={() => queue.retry(item.key)}>
              <RotateCw />
            </Button>
          </Tooltip>
        )}
        <Tooltip label={item.state === 'failed' ? 'Dismiss' : 'Cancel upload'}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={item.state === 'failed' ? `Dismiss ${item.file.name}` : `Cancel uploading ${item.file.name}`}
            onClick={() => (item.state === 'failed' ? queue.dismiss(item.key) : queue.cancel(item.key))}
          >
            <X />
          </Button>
        </Tooltip>
      </div>
    </li>
  )
}
