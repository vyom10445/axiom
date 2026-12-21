import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@/lib/api-client'
import { LIMITS, updatePaper, type Paper, type PaperChanges } from './api'

type Draft = {
  title: string
  authors: string
  publication_year: string
  venue: string
  doi: string
  arxiv_id: string
  url: string
  abstract: string
}

function draftOf(paper: Paper): Draft {
  return {
    title: paper.title,
    authors: paper.authors.join('\n'),
    publication_year: paper.publication_year?.toString() ?? '',
    venue: paper.venue ?? '',
    doi: paper.doi ?? '',
    arxiv_id: paper.arxiv_id ?? '',
    url: paper.url ?? '',
    abstract: paper.abstract ?? '',
  }
}

/**
 * The PATCH body: only fields whose value differs from the paper's, so an
 * untouched field keeps its provenance (e.g. "From the first page's layout")
 * instead of becoming "entered by you". Blank optional fields are sent as null.
 */
function changesBetween(paper: Paper, draft: Draft): PaperChanges {
  const changes: PaperChanges = {}
  const text = (value: string) => value.trim() || null
  if (draft.title.trim() !== paper.title) changes.title = draft.title.trim()
  const authors = draft.authors.split('\n').map((a) => a.trim()).filter(Boolean)
  if (authors.join('\n') !== paper.authors.join('\n')) changes.authors = authors
  const year = draft.publication_year.trim() ? Number(draft.publication_year) : null
  if (year !== paper.publication_year) changes.publication_year = year
  for (const field of ['venue', 'doi', 'arxiv_id', 'url', 'abstract'] as const) {
    if (text(draft[field]) !== paper[field]) changes[field] = text(draft[field])
  }
  return changes
}

/** Checks the server also makes, so most mistakes are explained before a request. */
function problemWith(draft: Draft): string | null {
  if (!draft.title.trim()) return 'A paper needs a title.'
  const year = draft.publication_year.trim()
  if (year && !/^\d{4}$/.test(year)) return 'Enter the year as four digits, such as 2017.'
  const authors = draft.authors.split('\n').filter((a) => a.trim())
  if (authors.length > LIMITS.authors) return `Up to ${LIMITS.authors} authors.`
  if (authors.some((a) => a.trim().length > LIMITS.author)) return `Each author name can be up to ${LIMITS.author} characters.`
  return null
}

/**
 * Correct a paper's details in place of its header. Whatever is saved becomes
 * the user's own value: extraction never overwrites it, and the provenance note
 * under it disappears. The server normalizes DOIs and arXiv IDs (so
 * "https://doi.org/10.1000/ABC" is stored as "10.1000/abc").
 */
export function PaperEditForm({ paper, onCancel, onSaved }: { paper: Paper; onCancel: () => void; onSaved: (p: Paper) => void }) {
  const [draft, setDraft] = useState(() => draftOf(paper))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  const set = (field: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setDraft((d) => ({ ...d, [field]: e.target.value }))
    setError(null)
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const problem = problemWith(draft)
    if (problem) return setError(problem)
    const changes = changesBetween(paper, draft)
    if (Object.keys(changes).length === 0) return onCancel() // nothing changed: no request
    setPending(true)
    try {
      onSaved(await updatePaper(paper.id, changes))
    } catch (err) {
      // 409: another paper has this DOI or arXiv ID; 422: the server's validation message.
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
      setPending(false)
    }
  }

  const field = (id: keyof Draft, label: string, input: React.ReactNode, hint?: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`edit-${id}`}>
        {label} {hint && <span className="font-normal text-subtle-foreground">{hint}</span>}
      </Label>
      {input}
    </div>
  )
  const describedBy = error ? errorId : undefined

  return (
    <form onSubmit={submit} aria-label="Edit paper details" className="mb-10 grid gap-5 rounded-md bg-card p-5 shadow-raised">
      {field('title', 'Title', <Input id="edit-title" value={draft.title} onChange={set('title')} maxLength={LIMITS.title} autoFocus aria-describedby={describedBy} />)}
      {field(
        'authors',
        'Authors',
        <Textarea id="edit-authors" value={draft.authors} onChange={set('authors')} placeholder={'Ada Lovelace\nAlan Turing'} className="min-h-20" aria-describedby={describedBy} />,
        'one per line, in byline order',
      )}
      <div className="grid gap-5 sm:grid-cols-[8rem_minmax(0,1fr)]">
        {field('publication_year', 'Year', <Input id="edit-publication_year" inputMode="numeric" value={draft.publication_year} onChange={set('publication_year')} maxLength={4} placeholder="2017" aria-describedby={describedBy} />)}
        {field('venue', 'Venue', <Input id="edit-venue" value={draft.venue} onChange={set('venue')} maxLength={LIMITS.venue} placeholder="Journal or conference" aria-describedby={describedBy} />)}
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        {field('doi', 'DOI', <Input id="edit-doi" value={draft.doi} onChange={set('doi')} maxLength={LIMITS.identifier} placeholder="10.1038/nature14539" aria-describedby={describedBy} />)}
        {field('arxiv_id', 'arXiv ID', <Input id="edit-arxiv_id" value={draft.arxiv_id} onChange={set('arxiv_id')} maxLength={LIMITS.identifier} placeholder="1706.03762" aria-describedby={describedBy} />)}
      </div>
      {field('url', 'Web page', <Input id="edit-url" type="url" value={draft.url} onChange={set('url')} maxLength={LIMITS.url} placeholder="https://" aria-describedby={describedBy} />)}
      {field('abstract', 'Abstract', <Textarea id="edit-abstract" value={draft.abstract} onChange={set('abstract')} maxLength={LIMITS.abstract} className="min-h-32" aria-describedby={describedBy} />)}

      {error && (
        <p id={errorId} role="alert" className="m-0 type-body text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" loading={pending}>
          Save details
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <span className="type-meta text-subtle-foreground">Saved values are yours: extraction won't change them.</span>
      </div>
    </form>
  )
}
