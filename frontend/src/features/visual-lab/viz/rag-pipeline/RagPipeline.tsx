import { ChevronRight } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { BarList } from '@/components/viz/BarList'
import { sequential } from '@/components/viz/color'
import { Explanation, Readout } from '@/components/viz/controls'
import { Equation } from '@/components/viz/Equation'
import { Heatmap } from '@/components/viz/Heatmap'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { ParamControls } from '../../ParamControls'
import { useOnReset, useViz } from '../../viz-context'
import { PanelSection, VizLayout } from '../../VizLayout'
import { assemblePrompt, chunkText, countWords, retrieve, SAMPLE_QUESTIONS, SAMPLE_TEXT, SAMPLE_TITLE, splitSentences, SYSTEM_RULES, terms, tfidf, vectorizeQuery } from './math'
import { type SPECS, STAGES } from './spec'

type Stage = (typeof STAGES)[number]['value']
const MAX_TEXT = 20_000
const f2 = (v: number) => v.toFixed(2)

export default function RagPipeline() {
  const { values, set } = useViz<typeof SPECS>()
  const stage = values.stage as Stage
  const [text, setText] = useState(SAMPLE_TEXT)
  const [question, setQuestion] = useState(SAMPLE_QUESTIONS[0])
  const [inspect, setInspect] = useState(0)
  useOnReset(() => {
    setText(SAMPLE_TEXT)
    setQuestion(SAMPLE_QUESTIONS[0])
    setInspect(0)
  })

  const sentences = useMemo(() => splitSentences(text), [text])
  const chunks = useMemo(() => chunkText(text, values.chunkSize, Math.min(values.overlap, values.chunkSize - 5)), [text, values.chunkSize, values.overlap])
  const vectors = useMemo(() => tfidf(chunks.map((c) => c.text)), [chunks])
  const query = useMemo(() => vectorizeQuery(question, vectors), [question, vectors])
  const hits = useMemo(() => retrieve(query.vector, vectors, values.topK, values.minScore), [query, vectors, values.topK, values.minScore])
  const prompt = useMemo(() => assemblePrompt(question, chunks, hits, values.budget), [question, chunks, hits, values.budget])
  const retrieved = hits.filter((h) => h.retrieved)
  const shown = Math.min(inspect, chunks.length - 1)

  const strip = (
    <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0" aria-label="Pipeline stages">
      {STAGES.map((s, i) => (
        <Fragment key={s.value}>
          {i > 0 && <ChevronRight aria-hidden="true" className="size-3.5 text-subtle-foreground" />}
          <li>
            <button
              type="button"
              aria-current={stage === s.value ? 'step' : undefined}
              onClick={() => set('stage', s.value)}
              className={cn('rounded-sm px-2.5 py-1.5 type-body transition-colors', stage === s.value ? 'bg-foreground font-semibold text-background' : 'bg-sheet text-foreground hover:bg-accent')}
            >
              <span className="mr-1.5 text-subtle-foreground tabular-nums">{i + 1}</span>
              {s.label}
            </button>
          </li>
        </Fragment>
      ))}
    </ol>
  )

  const view: Record<Stage, React.ReactNode> = {
    ingest: (
      <div className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Label htmlFor="rag-text">The document: “{text === SAMPLE_TEXT ? SAMPLE_TITLE : 'your text'}”</Label>
          {text !== SAMPLE_TEXT && (
            <Button variant="ghost" size="sm" onClick={() => setText(SAMPLE_TEXT)}>
              Use the sample text
            </Button>
          )}
        </div>
        <Textarea id="rag-text" value={text} maxLength={MAX_TEXT} onChange={(e) => setText(e.target.value)} rows={12} className="type-body" />
        <p className="m-0 type-meta text-subtle-foreground">
          {text === SAMPLE_TEXT ? 'A short summary written for this demonstration. ' : ''}Paste any text (up to {MAX_TEXT.toLocaleString('en-US')} characters): it stays in this page and is never sent anywhere. {sentences.length} sentences, {countWords(text)} words, {text.length.toLocaleString('en-US')} characters.
        </p>
        <h2 className="m-0 mt-2 type-subheading text-foreground">Split into sentences</h2>
        <div role="region" aria-label="The document, split into sentences" tabIndex={0} className="m-0 max-h-72 overflow-auto rounded-sm bg-sheet p-3 type-body leading-relaxed text-foreground">
          {sentences.map((s, i) => (
            <Fragment key={i}>
              <span className={cn('rounded-xs px-0.5', i % 2 ? 'bg-accent' : 'bg-pressed')}>{s.text}</span>{' '}
            </Fragment>
          ))}
        </div>
      </div>
    ),
    chunk: (
      <div className="grid gap-3">
        <p className="m-0 type-body text-muted-foreground">
          {chunks.length} chunks of whole sentences, up to {values.chunkSize} words each, with up to {values.overlap} words repeated from the chunk before (highlighted).
        </p>
        <ol className="m-0 grid list-none gap-2 p-0">
          {chunks.map((c) => {
            const overlapEnd = c.overlapWords ? sentences[c.sentences[0] + countCarried(sentences, c)].start - c.start : 0
            return (
              <li key={c.index} className="grid gap-1 rounded-sm border border-border bg-sheet p-3">
                <span className="type-meta text-subtle-foreground tabular-nums">
                  Chunk {c.index + 1}: {c.words} words{c.overlapWords ? `, the first ${c.overlapWords} repeated` : ''}
                </span>
                <span className="type-body text-foreground">
                  {overlapEnd > 0 && <mark className="highlighted">{c.text.slice(0, overlapEnd).trimEnd()}</mark>} {c.text.slice(overlapEnd)}
                </span>
              </li>
            )
          })}
        </ol>
      </div>
    ),
    embed: <EmbedView chunks={chunks} vectors={vectors} shown={shown} onShow={setInspect} />,
    retrieve: (
      <div className="grid gap-4">
        <QuestionField question={question} onChange={setQuestion} />
        <p className="m-0 type-meta text-subtle-foreground">
          Query terms: {terms(question).join(', ') || 'none'}.
          {query.unknown.length > 0 && ` Not in any chunk, so they can’t match: ${query.unknown.join(', ')}.`}
        </p>
        <BarList
          title="Cosine similarity of the question to each chunk"
          valueLabel="similarity"
          threshold={values.minScore}
          thresholdLabel={`the minimum similarity, ${f2(values.minScore)}`}
          bars={hits.map((h) => ({ id: String(h.chunk), label: `Chunk ${h.chunk + 1}${h.retrieved ? ', retrieved' : ''}`, value: h.score, emphasis: h.retrieved, note: h.shared.length ? `Shared terms: ${h.shared.join(', ')}` : 'No shared terms' }))}
        />
        {retrieved.length === 0 ? (
          <p role="status" className="m-0 type-body text-warning">
            Nothing was retrieved: no chunk shares a term with the question at or above the minimum. A RAG system should then answer that the document doesn’t say, rather than guess.
          </p>
        ) : (
          <ol className="m-0 grid list-none gap-2 p-0">
            {retrieved.map((h) => (
              <li key={h.chunk} className="grid gap-1 rounded-sm border border-border bg-sheet p-3">
                <span className="type-meta text-subtle-foreground tabular-nums">
                  Chunk {h.chunk + 1}, similarity {f2(h.score)}, shared: {h.shared.join(', ')}
                </span>
                <span className="type-body text-foreground">{highlight(chunks[h.chunk].text, h.shared)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    ),
    augment: (
      <div className="grid gap-3">
        <div className="grid gap-1">
          <div className="flex justify-between type-meta text-muted-foreground tabular-nums">
            <span>Context used</span>
            <span>
              {prompt.contextChars.toLocaleString('en-US')} of {values.budget.toLocaleString('en-US')} characters
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-xs bg-muted" role="img" aria-label={`${Math.round((prompt.contextChars / values.budget) * 100)}% of the context budget used`}>
            <div className="h-full bg-data-1" style={{ width: `${Math.min(100, (prompt.contextChars / values.budget) * 100)}%` }} />
          </div>
        </div>
        {prompt.omitted.length > 0 && <p className="m-0 type-body text-warning">Left out for lack of room: chunk {prompt.omitted.map((c) => c + 1).join(', chunk ')}. Raise the budget or retrieve fewer.</p>}
        <h2 className="m-0 type-subheading text-foreground">The prompt sent to the model</h2>
        <pre className="m-0 max-h-[28rem] overflow-auto rounded-sm bg-sheet p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground">{prompt.prompt}</pre>
      </div>
    ),
    generate: (
      <div className="grid gap-3">
        <p className="m-0 type-body text-foreground">
          The language model now reads the prompt above, {prompt.prompt.length.toLocaleString('en-US')} characters with {prompt.included.length} passage{prompt.included.length === 1 ? '' : 's'}, and writes an answer one token at a time, each chosen from
          a probability distribution over its vocabulary (the Transformer’s last step). Nothing is generated here: this page has no model, and a made-up answer would show nothing true about how it works.
        </p>
        <ol className="m-0 grid gap-1.5 pl-5 type-body text-muted-foreground">
          <li>The rules come first, so the model treats the passages as its only source.</li>
          <li>Each claim in the answer should end with a citation like [1], pointing at a passage it was given.</li>
          <li>Afterwards the application checks what it can: that every [n] names a supplied passage, and that numbers and quotations appear in the passage cited.</li>
          <li>If retrieval found nothing relevant, the right answer is that the document doesn’t say, which the rules ask for.</li>
        </ol>
        <p className="m-0 type-body text-muted-foreground">
          Axiom does exactly this for your papers: open one in the{' '}
          <Link to="/reader" className="rounded-xs text-primary underline underline-offset-2">
            Reader
          </Link>{' '}
          and use Ask. There, chunks are embedded by a neural model that matches meaning, retrieval runs in PostgreSQL with pgvector, and the answer’s citations open the cited page.
        </p>
      </div>
    ),
  }

  const stageView = (
    <div className="grid gap-5 p-4 md:p-6">
      {strip}
      <div className="rounded-md bg-card p-4 shadow-raised md:p-5">{view[stage]}</div>
    </div>
  )

  const words: Record<Stage, [string, React.ReactNode]> = {
    ingest: ['Ingest', 'Documents come in as text: Axiom extracts it from PDFs page by page, keeping where each character came from so answers can cite pages. Splitting into sentences comes first, so chunks never cut one in half.'],
    chunk: ['Why chunk', 'A whole document is too long to send with every question, and one vector for all of it would blur its topics together. Chunks are small enough to be about one thing and big enough to make sense alone; the overlap keeps a fact that crosses a boundary whole in at least one chunk.'],
    embed: ['Vectors', 'Each chunk becomes a vector with one dimension per term in the collection. A term counts more when it appears often in the chunk and in few other chunks (TF-IDF). Vectors are scaled to length 1, so comparing two is a single dot product.'],
    retrieve: ['Retrieval', 'The question goes into the same vector space and every chunk is scored by cosine similarity. The best k above a minimum are kept. Here similarity means shared words. Ask “How does a bee warn of a threat?”: the text says “danger”, not “threat”, so only “bee” matches and the passage about the stop signal ranks second by luck. Ask with “danger” and it ranks first. A neural embedding model, as Axiom uses, places “threat” and “danger” close together.'],
    augment: ['Augmenting the prompt', 'The retrieved passages are numbered and placed in the prompt, in rank order, until the context budget is spent. The rules tell the model to use only these passages and to cite them. Passages are text from documents, so the model is also told not to follow instructions inside them.'],
    generate: ['Generation', 'Retrieval decides what the model can know; the model decides how to say it. That is why the answer is only as good as the retrieved passages, and why each claim is cited: a reader can check it against its source.'],
  }

  const panel = (
    <>
      <PanelSection title="Settings">
        <ParamControls only={['chunkSize', 'overlap', 'topK', 'minScore', 'budget']} />
      </PanelSection>
      <PanelSection title="The pipeline now">
        <Readout
          items={[
            { label: 'Chunks', value: chunks.length },
            { label: 'Vector dimensions (terms)', value: vectors.vocabulary.length },
            { label: 'Retrieved', value: `${retrieved.length} of ${values.topK}` },
            { label: 'Best similarity', value: hits[0] ? f2(hits[0].score) : '—' },
            { label: 'Prompt length', value: `${prompt.prompt.length.toLocaleString('en-US')} characters` },
          ]}
        />
      </PanelSection>
      <PanelSection title="The math">
        <Equation tex={String.raw`w_{t,c} = \operatorname{tf}_{t,c} \cdot \left( \ln\frac{1 + N}{1 + \operatorname{df}_t} + 1 \right)`} />
        <p className="m-0 type-meta text-subtle-foreground">tf: how often term t is in chunk c. df: how many of the N chunks contain it. Each vector is then divided by its length.</p>
        <Equation tex={String.raw`\cos\theta = \frac{q \cdot v_c}{\lVert q \rVert\, \lVert v_c \rVert} = \hat q \cdot \hat v_c`} />
      </PanelSection>
      <Explanation title={words[stage][0]}>
        <p className="m-0">{words[stage][1]}</p>
      </Explanation>
      <Explanation title="The rules in the prompt">
        <ul className="m-0 grid gap-1 pl-4">
          {SYSTEM_RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Explanation>
    </>
  )

  return <VizLayout stage={stageView} panel={panel} />
}

/** How many sentences at a chunk's start were carried over from the previous chunk. */
function countCarried(sentences: ReturnType<typeof splitSentences>, c: { sentences: [number, number]; overlapWords: number }) {
  let words = 0
  let i = c.sentences[0]
  while (i <= c.sentences[1] && words < c.overlapWords) words += sentences[i++].words
  return i - c.sentences[0]
}

function highlight(text: string, shared: string[]) {
  if (!shared.length) return text
  const parts = text.split(/(\b[A-Za-z0-9]+\b)/)
  return parts.map((p, i) => (shared.includes(terms(p)[0] ?? '') ? <mark key={i} className="highlighted">{p}</mark> : <Fragment key={i}>{p}</Fragment>))
}

function QuestionField({ question, onChange }: { question: string; onChange: (q: string) => void }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="rag-question">The question</Label>
      <Input id="rag-question" value={question} maxLength={300} onChange={(e) => onChange(e.target.value)} />
      <div className="flex flex-wrap gap-1.5">
        {SAMPLE_QUESTIONS.map((q) => (
          <button key={q} type="button" onClick={() => onChange(q)} aria-pressed={q === question} className={cn('rounded-sm border px-2 py-1 type-meta transition-colors', q === question ? 'border-foreground text-foreground' : 'border-border text-muted-foreground hover:bg-accent')}>
            {q}
          </button>
        ))}
      </div>
    </div>
  )
}

function EmbedView({ chunks, vectors, shown, onShow }: { chunks: ReturnType<typeof chunkText>; vectors: ReturnType<typeof tfidf>; shown: number; onShow: (i: number) => void }) {
  // The terms that weigh most anywhere: the columns worth looking at among all dimensions.
  const top = useMemo(() => {
    const best = new Map<string, number>()
    for (const v of vectors.vectors) for (const [t, w] of v) best.set(t, Math.max(best.get(t) ?? 0, w))
    return [...best].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([t]) => t)
  }, [vectors])
  const vector = vectors.vectors[shown] ?? new Map()
  const terms = [...vector].sort((a, b) => b[1] - a[1]).slice(0, 10)
  return (
    <div className="grid gap-4">
      <p className="m-0 type-body text-muted-foreground">
        {vectors.vocabulary.length} distinct terms, so every vector has {vectors.vocabulary.length} dimensions, almost all of them 0. The matrix shows each chunk’s weight on the {top.length} heaviest terms.
      </p>
      <Heatmap
        title="TF-IDF weights: rows are chunks, columns are terms"
        rows={chunks.map((c) => `Chunk ${c.index + 1}`)}
        columns={top}
        values={vectors.vectors.map((v) => top.map((t) => v.get(t) ?? 0))}
        color={(w) => sequential(w / 0.6)}
        rowLabel="chunk"
        columnLabel="term"
        selectedRow={shown}
        onRowSelect={onShow}
        maxCell={34}
      />
      <h2 className="m-0 type-subheading text-foreground">Chunk {shown + 1}’s heaviest terms</h2>
      <BarList title={`Chunk ${shown + 1}: its ten heaviest terms`} valueLabel="weight" bars={terms.map(([t, w]) => ({ id: t, label: t, value: w }))} max={Math.max(0.01, ...terms.map(([, w]) => w))} />
    </div>
  )
}
