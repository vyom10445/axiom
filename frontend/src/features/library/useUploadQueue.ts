import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/lib/api-client'
import { fileSize } from '@/lib/format'
import { MAX_UPLOAD_BYTES, uploadPaper, type Paper } from './api'

export type UploadItem = {
  /** Identifies this attempt in the list (a file can be chosen twice). */
  key: string
  file: File
  workspaceId: string | null
  state: 'queued' | 'uploading' | 'failed'
  /** Bytes sent so far, and the request's total (the file plus multipart framing). */
  loaded: number
  total: number
  error: string | null
  /** Whether trying again could help: not for a refused type, size or duplicate. */
  retryable: boolean
}

/** Checks the server would also make, done first so a bad file isn't sent at all. */
function preflight(file: File): string | null {
  if (!file.name.toLowerCase().endsWith('.pdf')) return 'Only PDF files can be added (the name must end in .pdf).'
  if (file.size === 0) return 'The file is empty.'
  if (file.size > MAX_UPLOAD_BYTES) return `The file is ${fileSize(file.size)}; the limit is ${fileSize(MAX_UPLOAD_BYTES)}.`
  return null
}

/** Worth trying again: no response at all, or a server-side failure. A 409 or 415 won't change. */
function isTransient(error: unknown): boolean {
  return error instanceof ApiError && (error.isNetworkError || error.status >= 500)
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.isNetworkError ? `${error.message}. Check that the backend is running, then try again.` : error.message
  }
  return 'Something went wrong. Try again.'
}

let nextKey = 0

/**
 * The upload queue: files go up **one at a time**, in the order they were added.
 * Sequential is deliberate: parallel uploads share the same connection's bandwidth,
 * so they don't finish sooner in total, and each one finishes later.
 *
 * The queue lives in a ref (the source of truth, read synchronously by `pump`)
 * and is mirrored into state for rendering. `pump` is called from event handlers
 * and when an upload ends, never from an effect: React may run effects twice in
 * development, and an effect that starts an upload would then start it twice.
 *
 * Successful uploads leave the queue and are handed to `onUploaded`; the page
 * shows them in the catalogue from then on. When the queue runs dry, `onBatchDone`
 * gets everything uploaded since it last ran dry, so a batch ends in one toast,
 * not one per file. Leaving the page doesn't cancel an upload in flight: the
 * request completes and the paper is in the Library.
 */
export function useUploadQueue({ onUploaded, onBatchDone }: { onUploaded: (paper: Paper) => void; onBatchDone: (papers: Paper[]) => void }) {
  const queue = useRef<UploadItem[]>([])
  const [items, setItems] = useState<readonly UploadItem[]>([])
  const busy = useRef(false)
  const controllers = useRef(new Map<string, AbortController>())
  const batch = useRef<Paper[]>([])
  const callbacks = useRef({ onUploaded, onBatchDone })
  useEffect(() => {
    callbacks.current = { onUploaded, onBatchDone }
  })

  function commit(next: UploadItem[]) {
    queue.current = next
    setItems(next)
  }
  function patch(key: string, changes: Partial<UploadItem>) {
    commit(queue.current.map((item) => (item.key === key ? { ...item, ...changes } : item)))
  }
  function remove(key: string) {
    commit(queue.current.filter((item) => item.key !== key))
  }

  async function pump() {
    if (busy.current) return
    const item = queue.current.find((i) => i.state === 'queued')
    if (!item) {
      if (batch.current.length > 0) callbacks.current.onBatchDone(batch.current)
      batch.current = []
      return
    }
    busy.current = true
    const controller = new AbortController()
    controllers.current.set(item.key, controller)
    patch(item.key, { state: 'uploading', loaded: 0, total: item.file.size, error: null })
    try {
      const paper = await uploadPaper(
        item.file,
        { workspaceId: item.workspaceId },
        { signal: controller.signal, onProgress: ({ loaded, total }) => patch(item.key, { loaded, total }) },
      )
      remove(item.key)
      batch.current.push(paper)
      callbacks.current.onUploaded(paper)
    } catch (error) {
      if (controller.signal.aborted) remove(item.key) // cancelled: nothing to report
      else patch(item.key, { state: 'failed', error: failureMessage(error), retryable: isTransient(error) })
    } finally {
      controllers.current.delete(item.key)
      busy.current = false
      void pump()
    }
  }

  function add(files: Iterable<File>, workspaceId: string | null) {
    const added = Array.from(files, (file): UploadItem => {
      const problem = preflight(file)
      return {
        key: `upload-${nextKey++}`,
        file,
        workspaceId,
        state: problem ? 'failed' : 'queued',
        loaded: 0,
        total: file.size,
        error: problem,
        retryable: !problem,
      }
    })
    commit([...queue.current, ...added])
    void pump()
  }

  /** Stop an upload in flight, or take a waiting one off the queue. */
  function cancel(key: string) {
    const controller = controllers.current.get(key)
    if (controller) controller.abort()
    else remove(key)
  }

  function retry(key: string) {
    patch(key, { state: 'queued', error: null, loaded: 0 })
    void pump()
  }

  // Closing or reloading the tab *would* cancel uploads: ask the browser to confirm.
  const uploading = items.some((i) => i.state !== 'failed')
  useEffect(() => {
    if (!uploading) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [uploading])

  return { items, add, cancel, retry, dismiss: remove }
}
