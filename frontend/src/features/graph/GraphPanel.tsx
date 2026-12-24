import { BookOpen, ExternalLink, FileSearch, Library, Search, Share2, X } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip } from '@/components/ui/tooltip'
import type { GraphEdge, GraphEvidence, GraphNode, NodeKind, ResearchGraph } from './api'
import { countKinds, searchNodes } from './graph-model'
import { KindGlyph } from './NodeShape'
import { edgePhrase, evidenceSource, KIND_LABEL, KIND_SOURCE, openAlexUrl, plural } from './presentation'
import type { LinkingState } from './useOpenAlexLinking'

const CONNECTIONS_SHOWN = 12

type PanelProps = {
  graph: ResearchGraph
  byId: ReadonlyMap<string, GraphNode>
  selected: GraphNode | null
  focus: string | null
  onSelect: (id: string | null) => void
  onFocus: (id: string | null) => void
  linking: LinkingState
  onLink: (paperIds: string[]) => void
}

/** The canvas's inspector: find a node; then the node and the evidence for each link, or an overview. */
export function GraphPanel(props: PanelProps) {
  const { graph, selected } = props
  return (
    <div className="grid gap-7 p-5">
      <FindNode nodes={graph.nodes} onSelect={props.onSelect} />
      {selected ? <NodeDetail {...props} node={selected} /> : <Overview {...props} />}
    </div>
  )
}

function FindNode({ nodes, onSelect }: { nodes: GraphNode[]; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const inputId = useId()
  const matches = useMemo(() => searchNodes(nodes, query), [nodes, query])
  return (
    <div className="grid gap-2">
      <label htmlFor={inputId} className="type-meta text-subtle-foreground">
        Find a paper, author, method or topic
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle-foreground" aria-hidden />
        <Input id={inputId} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or title" className="pl-8" autoComplete="off" />
      </div>
      {query.trim() !== '' && (
        <ul className="m-0 grid list-none gap-0.5 p-0" aria-label="Matching nodes">
          {matches.length === 0 && <li className="type-meta text-subtle-foreground">Nothing in this graph matches.</li>}
          {matches.map((node) => (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect(node.id)
                  setQuery('')
                }}
                className="flex w-full items-center gap-2 rounded-xs px-2 py-1.5 text-left type-body text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              >
                <KindGlyph kind={node.kind} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{node.label}</span>
                <span className="shrink-0 type-meta text-subtle-foreground">{KIND_LABEL[node.kind].one}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// --- overview ---------------------------------------------------------------------------

function Overview({ graph, linking, onLink }: PanelProps) {
  const papers = graph.nodes.filter((node) => node.kind === 'paper')
  const analyzed = papers.filter((node) => node.paper?.analyzed).length
  const linked = papers.filter((node) => node.paper?.openalex.status === 'found').length
  const notFound = papers.filter((node) => node.paper?.openalex.status === 'not_found').length
  const noIdentifier = papers.filter((node) => node.paper?.openalex.status === 'no_identifier').length
  const toLink = papers.filter((node) => node.paper?.openalex.status === 'not_linked').map((node) => node.paper_id!)
  const references = papers.filter((node) => node.paper?.reference_list).length
  const counts = countKinds(graph.nodes)

  return (
    <>
      <section className="grid gap-3" aria-labelledby="graph-sources">
        <h2 id="graph-sources" className="m-0 type-subheading text-foreground">
          What it’s built from
        </h2>
        <p className="m-0 type-body text-muted-foreground">
          Every link comes from a record Axiom keeps, and each one shows its evidence when you select a node. Papers are never linked because they look alike.
        </p>
        <dl className="m-0 grid gap-2.5">
          <Coverage term="Analyses" value={`${analyzed} of ${papers.length} papers`} detail="Models, techniques, datasets and metrics are the names the analyses list." />
          <Coverage
            term="OpenAlex"
            value={`${linked} of ${papers.length} papers`}
            detail={[
              'Topics, concepts and citations from OpenAlex’s index.',
              notFound > 0 && `${plural(notFound, 'paper isn’t', 'papers aren’t')} in OpenAlex.`,
              noIdentifier > 0 && `${plural(noIdentifier, 'paper has', 'papers have')} no DOI or arXiv id to look up.`,
            ]
              .filter(Boolean)
              .join(' ')}
          />
          <Coverage term="Reference lists" value={`${references} of ${papers.length} papers`} detail="Found in the PDF’s text; a citation needs the cited paper’s arXiv id, DOI or full title." />
        </dl>
        {toLink.length > 0 && (
          <div className="grid gap-2 rounded-sm border border-border bg-card p-3">
            <p className="m-0 type-body text-foreground">
              {plural(toLink.length, 'paper hasn’t', 'papers haven’t')} been looked up in OpenAlex. Each lookup is one free request, by the paper’s DOI or arXiv id.
            </p>
            <LinkButton linking={linking} onClick={() => onLink(toLink)} label={`Look up ${plural(toLink.length, 'paper', 'papers')}`} />
          </div>
        )}
        {toLink.length === 0 && <LinkStatus linking={linking} />}
      </section>

      <section className="grid gap-3" aria-labelledby="graph-legend">
        <h2 id="graph-legend" className="m-0 type-subheading text-foreground">
          Kinds of node
        </h2>
        <ul className="m-0 grid list-none gap-2.5 p-0">
          {(Object.keys(KIND_LABEL) as NodeKind[]).map((kind) => (
            <li key={kind} className="grid grid-cols-[1rem_1fr] gap-x-2.5">
              <KindGlyph kind={kind} className="mt-0.5" />
              <span className="type-body text-foreground">
                {KIND_LABEL[kind].many} <span className="text-subtle-foreground tabular-nums">{counts[kind].toLocaleString()}</span>
              </span>
              <span className="col-start-2 type-meta text-muted-foreground">{KIND_SOURCE[kind]}</span>
            </li>
          ))}
        </ul>
        <p className="m-0 type-meta text-muted-foreground">Blue arrows are citations; dashed lines, a model named only as a point of comparison.</p>
      </section>
    </>
  )
}

function Coverage({ term, value, detail }: { term: string; value: string; detail: string }) {
  return (
    <div className="grid gap-0.5">
      <dt className="flex justify-between gap-3 type-body text-foreground">
        {term} <span className="tabular-nums text-muted-foreground">{value}</span>
      </dt>
      <dd className="m-0 type-meta text-muted-foreground">{detail}</dd>
    </div>
  )
}

function LinkButton({ linking, onClick, label }: { linking: LinkingState; onClick: () => void; label: string }) {
  return (
    <>
      <Button variant="secondary" size="sm" className="justify-self-start" disabled={linking.running} onClick={onClick}>
        <Share2 /> {linking.running ? `Looking up ${linking.done + 1} of ${linking.total}` : label}
      </Button>
      <LinkStatus linking={linking} />
    </>
  )
}

function LinkStatus({ linking }: { linking: LinkingState }) {
  if (!linking.message) return null
  return (
    <p role="status" className="m-0 type-meta text-muted-foreground">
      {linking.message}
    </p>
  )
}

// --- one node ---------------------------------------------------------------------------

function NodeDetail({ graph, byId, node, focus, onSelect, onFocus, linking, onLink }: PanelProps & { node: GraphNode }) {
  const edges = useMemo(() => graph.edges.filter((edge) => edge.source === node.id || edge.target === node.id), [graph.edges, node.id])
  const groups = useMemo(() => {
    const byPhrase = new Map<string, GraphEdge[]>()
    for (const edge of edges) {
      const phrase = edgePhrase(edge, node.id)
      byPhrase.set(phrase, [...(byPhrase.get(phrase) ?? []), edge])
    }
    return [...byPhrase.entries()]
  }, [edges, node.id])
  const external = openAlexUrl(node.id, node.paper?.openalex.work_id)
  const aliases = node.names.filter((name) => name !== node.label)

  return (
    <article className="grid gap-5" aria-labelledby="graph-node-title">
      <header className="grid gap-1.5">
        <div className="flex items-center gap-2">
          <KindGlyph kind={node.kind} />
          <span className="flex-1 type-meta text-subtle-foreground">{KIND_LABEL[node.kind].one}</span>
          <Tooltip label="Close">
            <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={() => onSelect(null)}>
              <X />
            </Button>
          </Tooltip>
        </div>
        <h2 id="graph-node-title" className="m-0 type-heading text-foreground">
          {node.label}
        </h2>
        {aliases.length > 0 && <p className="m-0 type-meta text-muted-foreground">Also written {aliases.map((name) => `“${name}”`).join(', ')}</p>}
        {node.topic && <p className="m-0 type-meta text-muted-foreground">{[node.topic.subfield, node.topic.field].filter(Boolean).join(', in ')}</p>}
        {node.kind !== 'paper' && <p className="m-0 type-meta text-muted-foreground">{KIND_SOURCE[node.kind]}</p>}
      </header>

      {node.paper && node.paper_id && <PaperFacts node={node} linking={linking} onLink={onLink} />}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => onFocus(focus === node.id ? null : node.id)}>
          {focus === node.id ? 'Show the whole graph' : 'Show only what’s linked to it'}
        </Button>
        {external && (
          <Button asChild variant="ghost" size="sm">
            <a href={external} target="_blank" rel="noreferrer">
              <ExternalLink /> OpenAlex
            </a>
          </Button>
        )}
      </div>

      {groups.length === 0 ? (
        <p className="m-0 type-body text-muted-foreground">Nothing in this graph is linked to it yet.</p>
      ) : (
        groups.map(([phrase, list]) => <ConnectionGroup key={phrase} phrase={phrase} edges={list} from={node.id} byId={byId} onSelect={onSelect} />)
      )}
    </article>
  )
}

function PaperFacts({ node, linking, onLink }: { node: GraphNode; linking: LinkingState; onLink: (ids: string[]) => void }) {
  const paper = node.paper!
  const id = node.paper_id!
  const openalex = paper.openalex
  return (
    <div className="grid gap-3">
      <p className="m-0 type-body text-muted-foreground">
        {[paper.year, paper.venue].filter(Boolean).join(', ') || 'No year or venue recorded'}.
        {paper.authors.length > 0 && ` ${plural(paper.authors.length, 'author', 'authors')}.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="primary" size="sm">
          <Link to={`/reader/${id}`}>
            <BookOpen /> Read
          </Link>
        </Button>
        <Button asChild variant="secondary" size="sm">
          <Link to={`/library/${id}`}>
            <Library /> Library record
          </Link>
        </Button>
        <Button asChild variant="secondary" size="sm">
          <Link to={`/intelligence/${id}`}>
            <FileSearch /> {paper.analyzed ? 'Analysis' : 'Analyze it'}
          </Link>
        </Button>
      </div>
      <dl className="m-0 grid gap-2 type-meta">
        <Fact term="Analysis" value={paper.analyzed ? 'Its models, techniques, datasets and metrics are linked.' : 'Not analyzed, so none of its methods or datasets are linked.'} />
        <Fact
          term="OpenAlex"
          value={
            openalex.status === 'found'
              ? `Matched by its ${openalex.matched_by === 'openalex_id' ? 'OpenAlex id' : openalex.matched_by === 'doi' ? 'DOI' : 'arXiv DOI'} to “${openalex.title ?? openalex.work_id}”, which cites ${plural(openalex.references ?? 0, 'work', 'works')}.`
              : openalex.status === 'not_found'
                ? 'None of its identifiers is in OpenAlex.'
                : openalex.status === 'no_identifier'
                  ? 'It has no DOI, arXiv id or OpenAlex id to look it up by. Add one in its Library record.'
                  : 'Not looked up yet.'
          }
        />
        <Fact
          term="Reference list"
          value={paper.reference_list ? 'Found in its PDF’s text, and searched for the other papers here.' : paper.has_text ? 'None found in its PDF’s text.' : 'Its PDF’s text isn’t available.'}
        />
      </dl>
      {(openalex.status === 'not_linked' || openalex.status === 'not_found') && (
        <LinkButton linking={linking} onClick={() => onLink([id])} label={openalex.status === 'not_found' ? 'Look it up again' : 'Look it up in OpenAlex'} />
      )}
    </div>
  )
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2">
      <dt className="text-subtle-foreground">{term}</dt>
      <dd className="m-0 text-muted-foreground">{value}</dd>
    </div>
  )
}

function ConnectionGroup({ phrase, edges, from, byId, onSelect }: { phrase: string; edges: GraphEdge[]; from: string; byId: ReadonlyMap<string, GraphNode>; onSelect: (id: string) => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? edges : edges.slice(0, CONNECTIONS_SHOWN)
  return (
    <section className="grid gap-2.5">
      <h3 className="m-0 type-subheading text-foreground">
        {phrase} <span className="font-normal text-subtle-foreground tabular-nums">{edges.length}</span>
      </h3>
      <ul className="m-0 grid list-none gap-3 p-0">
        {shown.map((edge) => {
          const other = byId.get(edge.source === from ? edge.target : edge.source)
          if (!other) return null
          return (
            <li key={edge.id} className="grid gap-1.5 border-l-2 border-border pl-3">
              <button type="button" onClick={() => onSelect(other.id)} className="flex items-start gap-2 rounded-xs text-left type-body font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                <KindGlyph kind={other.kind} className="mt-0.5 shrink-0" />
                {other.label}
              </button>
              {edge.evidence.map((evidence, index) => (
                <Evidence key={index} evidence={evidence} />
              ))}
            </li>
          )
        })}
      </ul>
      {edges.length > CONNECTIONS_SHOWN && (
        <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${edges.length}`}
        </Button>
      )}
    </section>
  )
}

function Evidence({ evidence }: { evidence: GraphEvidence }) {
  const quote = evidence.source === 'analysis' ? evidence.text : evidence.source === 'pdf' ? evidence.excerpt : null
  return (
    <div className="grid gap-1">
      <p className="m-0 type-meta text-subtle-foreground">
        {evidenceSource(evidence)}
        {evidence.status === 'inferred' && ' (the analysis’s reading, not stated by the paper)'}
        {evidence.baseline && ' (named as a point of comparison)'}
      </p>
      {quote && (
        <blockquote className="m-0 type-meta text-muted-foreground">
          <Highlighted text={quote} part={evidence.source === 'pdf' ? evidence.match : evidence.label} />
        </blockquote>
      )}
    </div>
  )
}

/** `text`, with the first occurrence of `part` (case-insensitive) in bold. */
function Highlighted({ text, part }: { text: string; part?: string | null }) {
  const index = part ? text.toLocaleLowerCase().indexOf(part.toLocaleLowerCase()) : -1
  if (!part || index < 0) return <>“{text}”</>
  return (
    <>
      “{text.slice(0, index)}
      <strong className="font-semibold text-foreground">{text.slice(index, index + part.length)}</strong>
      {text.slice(index + part.length)}”
    </>
  )
}
