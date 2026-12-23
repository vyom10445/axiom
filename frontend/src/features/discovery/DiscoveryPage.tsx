import { BookmarkPlus, ChevronLeft, ChevronRight, ExternalLink, FileDown, LibraryBig, Search, SearchX, Telescope, Timer } from 'lucide-react'
import { useCallback, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import {
  LIMITS,
  MODES,
  savePaper,
  searchPapers,
  SORT_LABEL,
  SOURCES,
  type DiscoveryResult,
  type DiscoverySearch,
  type SearchMode,
  type SearchParams,
  type SortOrder,
  type SourceName,
} from './api'

const module = getModule('discovery')
const stage = getStage(module.stage)
const NUMBER = new Intl.NumberFormat()

/**
 * /discovery: search OpenAlex or arXiv, and save what you choose to the Library.
 *
 * The search is in the URL (`?source=&mode=&q=&sort=&page=`), like the Library's view:
 * Back, Forward, reload and links all work. Unlike the Library's search, it runs
 * only when asked (Search or Enter), never while typing: every OpenAlex search
 * spends a shared daily budget, and arXiv asks for three seconds between requests.
 *
 * Results show what the source gave, and say so when it gave nothing (no
 * abstract, no PDF). Saving sends only the result's id; the server looks the
 * record up itself (docs/ARCHITECTURE.md §6.16).
 */
export function DiscoveryPage() {
  useDocumentTitle(module.name)
  const [searchParams, setSearchParams] = useSearchParams()
  const source = (searchParams.get('source') === 'arxiv' ? 'arxiv' : 'openalex') satisfies SourceName
  const sourceInfo = SOURCES.find((s) => s.name === source)!
  const params: SearchParams = {
    source,
    q: searchParams.get('q') ?? '',
    mode: (MODES.some((m) => m.value === searchParams.get('mode')) ? searchParams.get('mode') : 'topic') as SearchMode,
    sort: (sourceInfo.sorts.includes(searchParams.get('sort') as SortOrder) ? searchParams.get('sort') : 'relevance') as SortOrder,
    page: Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1),
  }

  /** Change the search. Page goes back to 1 unless it's the change. */
  const go = useCallback(
    (changes: Partial<SearchParams>) => {
      const next = new URLSearchParams(window.location.search)
      for (const [key, value] of Object.entries({ page: 1, ...changes })) {
        const isDefault = (key === 'page' && value === 1) || (key === 'source' && value === 'openalex') || (key === 'mode' && value === 'topic') || (key === 'sort' && value === 'relevance')
        if (value === '' || isDefault) next.delete(key)
        else next.set(key, String(value))
      }
      setSearchParams(next)
    },
    [setSearchParams],
  )

  return (
    // Wide: results are the page's content. The search panel and abstracts keep the reading width.
    <DocumentLayout wide>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', STAGE_STYLES[module.stage].text)}>{stage.name}</span>}
        title={module.name}
        description="Search open scholarly catalogues for papers on your topic, then save the ones you want to your Library, with their PDF when a free copy exists."
      />

      <div className="grid gap-10">
        <SearchComposer key={`${params.source}|${params.mode}|${params.q}`} params={params} onSearch={go} />
        {params.q ? <Results params={params} onChange={go} /> : <BeforeSearch />}
      </div>
    </DocumentLayout>
  )
}

/**
 * Where to search, how, and for what. The source and mode are radio groups (arrow
 * keys move between options); the text is sent with the button or Enter.
 * Keyed by the URL's search, so Back restores what was typed.
 */
function SearchComposer({ params, onSearch }: { params: SearchParams; onSearch: (changes: Partial<SearchParams>) => void }) {
  const [source, setSource] = useState(params.source)
  const [mode, setMode] = useState(params.mode)
  const [text, setText] = useState(params.q)
  const inputId = useId()
  const modeInfo = MODES.find((m) => m.value === mode)!
  const sourceInfo = SOURCES.find((s) => s.name === source)!

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const q = text.trim()
    if (!q) return
    const sort = sourceInfo.sorts.includes(params.sort) ? params.sort : 'relevance'
    onSearch({ source, mode, q, sort })
  }

  return (
    <form role="search" onSubmit={submit} className="grid max-w-reading gap-4 rounded-md bg-card p-4 shadow-raised md:p-5">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <Segmented
          legend="Source"
          name="source"
          value={source}
          options={SOURCES.map((s) => ({ value: s.name, label: s.label }))}
          onChange={(value) => setSource(value as SourceName)}
        />
        <Segmented
          legend="Search in"
          name="mode"
          value={mode}
          options={MODES.map((m) => ({ value: m.value, label: m.label, title: m.hint }))}
          onChange={(value) => setMode(value as SearchMode)}
        />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor={inputId} className="sr-only">
          {`Search ${sourceInfo.label} by ${modeInfo.label.toLowerCase()}`}
        </label>
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
          <input
            id={inputId}
            type="search"
            value={text}
            maxLength={LIMITS.query}
            onChange={(e) => setText(e.target.value)}
            placeholder={modeInfo.placeholder}
            autoComplete="off"
            className={
              'h-10 w-full min-w-0 rounded-sm border border-input bg-sheet pr-3 pl-9 text-base text-foreground ' +
              'shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--ink)_6%,transparent)] transition-colors placeholder:text-subtle-foreground ' +
              'hover:border-muted-foreground focus-visible:border-ring focus-visible:outline-offset-0'
            }
          />
        </div>
        <Button type="submit" variant="primary" size="lg" disabled={!text.trim()}>
          <Telescope /> Search {sourceInfo.label}
        </Button>
      </div>

      <p className="m-0 max-w-reading type-meta text-subtle-foreground">
        {sourceInfo.coverage} {modeInfo.hint}.
      </p>
    </form>
  )
}

type Option = { value: string; label: string; title?: string }

/** A labelled row of radio buttons drawn as one segmented control. Native radios: keyboard and screen readers work as usual. */
function Segmented({ legend, name, value, options, onChange }: { legend: string; name: string; value: string; options: Option[]; onChange: (value: string) => void }) {
  return (
    <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 type-meta text-subtle-foreground">{legend}</legend>
      <div className="flex flex-wrap gap-0.5 rounded-sm bg-muted p-0.5">
        {options.map((option) => (
          <label
            key={option.value}
            title={option.title}
            className={cn(
              'relative cursor-pointer rounded-xs px-2.5 py-1 type-body transition-colors duration-150',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring',
              value === option.value ? 'bg-card font-semibold text-foreground shadow-raised' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function BeforeSearch() {
  return (
    <EmptyState
      icon={Telescope}
      tone={STAGE_STYLES.collect.text}
      preview="list"
      title="Search for papers to add to your Library"
      description="Pick a source and where to look, then search. Results come straight from the source: their titles, authors, abstracts and identifiers, with nothing filled in. Saving one adds it to your Library; its PDF is downloaded only if you choose to."
    />
  )
}

/** One page of results for the search in the URL. */
function Results({ params, onChange }: { params: SearchParams; onChange: (changes: Partial<SearchParams>) => void }) {
  const { source, q, mode, sort, page } = params
  const fetchResults = useCallback((signal: AbortSignal) => searchPapers(signal, { source, q, mode, sort, page }), [source, q, mode, sort, page])
  const search = useApiQuery(fetchResults)
  // Papers saved on this page, by result: the server's search marks them on the next search.
  const [saved, setSaved] = useState<Record<string, string>>({})
  const sourceInfo = SOURCES.find((s) => s.name === source)!

  return (
    <section aria-labelledby="results-title" aria-busy={search.status === 'loading'}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 items-baseline gap-3">
          <h2 id="results-title" className="m-0 type-heading text-foreground">
            Results
          </h2>
          <span role="status" className="type-meta text-subtle-foreground">
            {search.status === 'success' && resultCount(search.data, sourceInfo.label)}
          </span>
        </div>
        <label className="flex items-center gap-2 type-meta text-subtle-foreground">
          Sort
          <NativeSelect value={sort} onChange={(e) => onChange({ sort: e.target.value as SortOrder })} aria-label="Sort results" className="w-auto">
            {sourceInfo.sorts.map((value) => (
              <option key={value} value={value}>
                {SORT_LABEL[value]}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>

      {search.status === 'loading' && (
        <>
          <ResultsSkeleton />
          <p className="sr-only" role="status">
            {`Searching ${sourceInfo.label}`}
          </p>
        </>
      )}

      {search.status === 'error' && <SearchFailure error={search.error} source={source} onRetry={search.reload} onChange={onChange} />}

      {search.status === 'success' &&
        (search.data.results.length === 0 ? (
          <EmptyState
            icon={SearchX}
            tone={STAGE_STYLES.collect.text}
            title={page > 1 ? 'No more results' : `${sourceInfo.label} found nothing for “${q}”`}
            description={
              page > 1
                ? 'This search has no results this far. Go back to the first page, or refine the search.'
                : `Searched ${MODES.find((m) => m.value === mode)!.hint.toLowerCase()}. Try fewer or broader words, another field (Topic finds the most), or the other source.`
            }
            actions={
              page > 1 ? (
                <Button variant="secondary" size="sm" onClick={() => onChange({ page: 1 })}>
                  First page
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => onChange({ source: source === 'openalex' ? 'arxiv' : 'openalex', sort: 'relevance' })}>
                  Search {source === 'openalex' ? 'arXiv' : 'OpenAlex'} instead
                </Button>
              )
            }
          />
        ) : (
          <>
            <ol className="m-0 grid list-none gap-0 divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised" start={(page - 1) * LIMITS.perPage + 1}>
              {search.data.results.map((result) => (
                <li key={result.source_id}>
                  <ResultRow
                    result={result}
                    libraryPaperId={result.library_paper_id ?? saved[result.source_id] ?? null}
                    onSaved={(paperId) => setSaved((map) => ({ ...map, [result.source_id]: paperId }))}
                  />
                </li>
              ))}
            </ol>
            {search.data.skipped > 0 && (
              <p className="m-0 mt-2 type-meta text-subtle-foreground">
                {search.data.skipped === 1 ? 'One record' : `${search.data.skipped} records`} on this page had no title in {sourceInfo.label} and {search.data.skipped === 1 ? 'is' : 'are'} not shown.
              </p>
            )}
            <Pager data={search.data} onPage={(next) => onChange({ page: next })} />
          </>
        ))}
    </section>
  )
}

function resultCount(data: DiscoverySearch, source: string): string {
  if (data.total === 0) return ''
  const first = (data.page - 1) * data.per_page + 1
  const last = first + data.results.length - 1
  const range = data.results.length ? `${NUMBER.format(first)}–${NUMBER.format(last)} of ` : ''
  return `${range}${NUMBER.format(data.total)} in ${source}${data.cached ? ', from a search moments ago' : ''}`
}

/** What went wrong with the source, and the way forward: wait, switch source, or change the search. */
function SearchFailure({
  error,
  source,
  onRetry,
  onChange,
}: {
  error: ApiError
  source: SourceName
  onRetry: () => void
  onChange: (changes: Partial<SearchParams>) => void
}) {
  const other = source === 'openalex' ? 'arxiv' : 'openalex'
  const otherLabel = SOURCES.find((s) => s.name === other)!.label
  if (error.status === 429) {
    return (
      <EmptyState
        icon={Timer}
        tone="text-warning"
        title="The source is limiting requests"
        description={error.message}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Try again
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onChange({ source: other, sort: 'relevance' })}>
              Search {otherLabel} instead
            </Button>
          </>
        }
      />
    )
  }
  if (error.status === 422) {
    return (
      <EmptyState
        icon={SearchX}
        tone={STAGE_STYLES.collect.text}
        title="This search can't be run"
        description={`${error.message}.`.replace(/\.\.$/, '.')}
        actions={
          <Button variant="secondary" size="sm" onClick={() => onChange({ page: 1 })}>
            First page
          </Button>
        }
      />
    )
  }
  return <ErrorNotice title="Couldn't search" error={error} onRetry={onRetry} />
}

/**
 * One result: what the source says about the paper, and the save actions.
 * The title links to the paper's page at the source or publisher (it opens there, not in Axiom).
 */
function ResultRow({ result, libraryPaperId, onSaved }: { result: DiscoveryResult; libraryPaperId: string | null; onSaved: (paperId: string) => void }) {
  const toast = useToast()
  const [saving, setSaving] = useState<'record' | 'pdf' | null>(null)
  const [open, setOpen] = useState(false)
  const abstractId = useId()
  const sourceLabel = SOURCES.find((s) => s.name === result.source)!.label

  async function save(includePdf: boolean) {
    setSaving(includePdf ? 'pdf' : 'record')
    try {
      const response = await savePaper(result, includePdf)
      onSaved(response.paper.id)
      if (response.pdf_status === 'failed') {
        toast({ title: 'Saved without the PDF', description: response.pdf_detail ?? undefined, tone: 'warning' })
      } else {
        toast({
          title: response.pdf_status === 'saved' ? 'Saved with the PDF' : 'Saved to Library',
          description: response.pdf_status === 'saved' ? `${response.paper.title}. Its text is being read now.` : response.paper.title,
          tone: 'success',
        })
      }
    } catch (error) {
      toast({ title: "Couldn't save the paper", description: error instanceof ApiError ? error.message : undefined, tone: 'danger' })
    } finally {
      setSaving(null)
    }
  }

  const facts = [
    result.publication_date ? (
      <PublicationDate key="date" date={result.publication_date} source={sourceLabel} />
    ) : result.publication_year ? (
      <span key="date">{result.publication_year}</span>
    ) : null,
    result.venue ? (
      <span key="venue" className="min-w-0 truncate">
        {result.venue}
      </span>
    ) : null,
    result.cited_by_count !== null ? <span key="cited">{result.cited_by_count === 1 ? 'Cited once' : `Cited ${NUMBER.format(result.cited_by_count)} times`}</span> : null,
    result.kind && result.kind !== 'preprint' && result.kind !== 'article' ? <span key="kind">{kindLabel(result.kind)}</span> : null,
  ].filter(Boolean)

  return (
    <article className="grid gap-x-6 gap-y-1 px-5 py-4 md:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <h3 className="m-0 type-subheading">
          {result.url ? (
            <a href={result.url} target="_blank" rel="noopener noreferrer" className="rounded-xs text-foreground no-underline hover:text-primary hover:underline">
              {result.title}
              <ExternalLink aria-hidden="true" className="ml-1 inline size-3 align-[-1px] text-subtle-foreground" />
              <span className="sr-only"> (opens {sourceLabel === 'arXiv' ? 'arXiv' : 'the publisher’s or OpenAlex’s page'} in a new tab)</span>
            </a>
          ) : (
            result.title
          )}
        </h3>
        <p className={cn('m-0 mt-1 line-clamp-2 type-body', result.authors.length ? 'text-muted-foreground' : 'text-subtle-foreground')}>
          {result.authors.length ? authorLine(result.authors, result.authors_truncated) : `No authors given by ${sourceLabel}`}
        </p>
        {facts.length > 0 && <p className="m-0 mt-1.5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 type-meta text-subtle-foreground">{facts}</p>}

        <p className="m-0 mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 type-meta">
          {result.doi && <Identifier label="DOI" value={result.doi} href={`https://doi.org/${result.doi}`} />}
          {result.arxiv_id && <Identifier label="arXiv" value={result.arxiv_id} href={`https://arxiv.org/abs/${result.arxiv_id}`} />}
          {result.source === 'openalex' && result.openalex_id && !result.doi && (
            <Identifier label="OpenAlex" value={result.openalex_id} href={`https://openalex.org/${result.openalex_id}`} />
          )}
        </p>

        {result.abstract ? (
          <div className="mt-2">
            <p id={abstractId} className={cn('m-0 max-w-reading type-body text-muted-foreground', !open && 'line-clamp-2')}>
              {result.abstract}
            </p>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={abstractId}
              onClick={() => setOpen((value) => !value)}
              className="mt-1 cursor-pointer rounded-xs border-0 bg-transparent p-0 type-meta text-primary hover:underline"
            >
              {open ? 'Show less' : 'Show the abstract'}
            </button>
          </div>
        ) : (
          <p className="m-0 mt-2 type-meta text-subtle-foreground">No abstract from {sourceLabel}.</p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-start gap-2 md:mt-0 md:w-44 md:flex-col md:items-stretch">
        {libraryPaperId ? (
          <>
            <Badge variant="success" className="md:self-start">
              <LibraryBig /> In your Library
            </Badge>
            <Button asChild variant="secondary" size="sm">
              <Link to={`/library/${libraryPaperId}`}>Open its record</Link>
            </Button>
          </>
        ) : (
          <>
            {result.pdf_url && (
              <Button variant="primary" size="sm" loading={saving === 'pdf'} disabled={saving !== null} onClick={() => save(true)}>
                <FileDown /> Save with PDF
              </Button>
            )}
            <Button variant="secondary" size="sm" loading={saving === 'record'} disabled={saving !== null} onClick={() => save(false)}>
              <BookmarkPlus /> {result.pdf_url ? 'Save details only' : 'Save to Library'}
            </Button>
            <span className="type-meta text-subtle-foreground">
              {result.pdf_url
                ? result.source === 'arxiv'
                  ? 'Free PDF from arXiv'
                  : 'A free copy is listed; checked when saved'
                : `No PDF listed by ${sourceLabel}`}
            </span>
          </>
        )}
      </div>
    </article>
  )
}

function Identifier({ label, value, href }: { label: string; value: string; href: string }) {
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1.5">
      <span className="text-subtle-foreground">{label}</span>
      <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 rounded-xs font-mono break-all text-muted-foreground no-underline hover:text-primary hover:underline">
        {value}
      </a>
    </span>
  )
}

function Pager({ data, onPage }: { data: DiscoverySearch; onPage: (page: number) => void }) {
  const beyond = data.total > data.reachable && !data.has_more
  if (data.page === 1 && !data.has_more) return null
  return (
    <nav aria-label="Result pages" className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <Button variant="secondary" size="sm" disabled={data.page === 1} onClick={() => onPage(data.page - 1)}>
        <ChevronLeft /> Previous
      </Button>
      <span className="type-meta text-subtle-foreground">
        {beyond ? `Only the first ${NUMBER.format(data.reachable)} results can be paged through. Refine the search to reach others.` : `Page ${data.page}`}
      </span>
      <Button variant="secondary" size="sm" disabled={!data.has_more} onClick={() => onPage(data.page + 1)}>
        Next <ChevronRight />
      </Button>
    </nav>
  )
}

function ResultsSkeleton() {
  return (
    <ul className="m-0 list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised" aria-hidden="true">
      {[68, 54, 61].map((width, i) => (
        <li key={i} className="grid gap-2.5 px-5 py-4.5">
          <span className="skeleton h-3.5" style={{ width: `${width}%` }} />
          <span className="skeleton h-3" style={{ width: `${width - 22}%` }} />
          <span className="skeleton h-2.5 w-56" />
          <span className="skeleton h-3 w-11/12" />
        </li>
      ))}
    </ul>
  )
}

/** "Ashish Vaswani, Noam Shazeer, Niki Parmar and 5 more". */
function authorLine(authors: readonly string[], truncated: boolean, shown = 4): string {
  if (authors.length <= shown + 1 && !truncated) return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(authors)
  return `${authors.slice(0, shown).join(', ')} and ${truncated ? 'more than ' : ''}${NUMBER.format(authors.length - shown)} more`
}

/**
 * The date as the source gives it, read as a calendar date (no time zone shift).
 * 1 January is shown as the year alone: sources (OpenAlex especially) use YYYY-01-01
 * when only the year is known, and "January 1, 2023" would claim a precision they don't have.
 */
function PublicationDate({ date, source }: { date: string; source: string }) {
  const [year, month, day] = date.split('-').map(Number)
  if (!month || !day || (month === 1 && day === 1)) {
    return (
      <time dateTime={String(year)} title={month ? `${source} gives ${date}, often a stand-in when only the year is known` : undefined}>
        {year}
      </time>
    )
  }
  const label = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(year, month - 1, day))
  return <time dateTime={date}>{label}</time>
}

/** OpenAlex's types ("book-chapter", "proceedings-article") in words. */
function kindLabel(kind: string): string {
  const words = kind.replace(/-/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
