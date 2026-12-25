import { useRef, useState } from 'react'
import { AnswerView } from '@/features/reader/AnswerView'
import type { AnswerSource } from '@/features/reader/api'
import { cn } from '@/lib/utils'
import { type Excerpt, PaperExcerpt } from './PaperExcerpt'
import { RECORDED_ANSWERS } from './recorded'

const PAPER = 'Attention Is All You Need'

/** The cited passages, verbatim from the paper (footnote marks left out), keyed by "question index:source number". */
const PASSAGES: Record<string, Excerpt> = {
  '0:2': {
    section: '3.2.1 Scaled Dot-Product Attention',
    before:
      'While for small values of dₖ the two mechanisms perform similarly, additive attention outperforms dot product attention without scaling for larger values of dₖ [3].',
    marked:
      'We suspect that for large values of dₖ, the dot products grow large in magnitude, pushing the softmax function into regions where it has extremely small gradients.',
    after: 'To counteract this effect, we scale the dot products by 1/√dₖ.',
    source: `${PAPER}, page 4`,
  },
  '1:2': {
    section: '5.2 Hardware and Schedule',
    marked: 'We trained our models on one machine with 8 NVIDIA P100 GPUs.',
    after:
      'For our base models using the hyperparameters described throughout the paper, each training step took about 0.4 seconds. We trained the base models for a total of 100,000 steps or 12 hours. For our big models, (described on the bottom line of table 3), step time was 1.0 seconds. The big models were trained for 300,000 steps (3.5 days).',
    source: `${PAPER}, page 7`,
  },
  '1:1': {
    section: 'Abstract',
    before: 'On the WMT 2014 English-to-French translation task,',
    marked: 'our model establishes a new single-model state-of-the-art BLEU score of 41.8 after training for 3.5 days on eight GPUs,',
    after: 'a small fraction of the training costs of the best models from the literature.',
    source: `${PAPER}, page 1`,
  },
  '2:4': {
    section: 'Table 2',
    marked:
      'The Transformer achieves better BLEU scores than previous state-of-the-art models on the English-to-German and English-to-French newstest2014 tests at a fraction of the training cost.',
    source: `${PAPER}, page 8`,
  },
  '2:7': {
    section: '6.1 Machine Translation',
    before: 'Table 2 summarizes our results and compares our translation quality and training costs to other model architectures from the literature.',
    marked:
      'We estimate the number of floating point operations used to train a model by multiplying the training time, the number of GPUs used, and an estimate of the sustained single-precision floating-point capacity of each GPU.',
    source: `${PAPER}, page 8`,
  },
}
PASSAGES['2:2'] = PASSAGES['1:2']

const firstCited = (question: number) => RECORDED_ANSWERS[question].sources.find((s) => s.cited)!.number
// The training answer rests mostly on page 7; open there rather than at the abstract.
const OPENS_AT = [firstCited(0), 2, firstCited(2)]

/**
 * The Reader's question panel on a real paper, replayed: the app's own AnswerView with
 * recorded answers. A citation marker brings up its passage and draws the line to it.
 */
export function ReaderDemo() {
  const [question, setQuestion] = useState(0)
  const [source, setSource] = useState(OPENS_AT[0])
  const pageRef = useRef<HTMLDivElement>(null)

  function ask(index: number) {
    setQuestion(index)
    setSource(OPENS_AT[index])
  }

  function openSource(opened: AnswerSource) {
    setSource(opened.number)
    // Stacked on a small screen, the passage can be out of view: go to it, as the Reader does.
    requestAnimationFrame(() => pageRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }

  const key = `${question}:${source}`
  const given = RECORDED_ANSWERS[question].sources
  return (
    <div className="grid lg:h-full lg:min-h-[37rem] lg:grid-cols-[1fr_25rem]">
      <div ref={pageRef} className="relative order-2 grid scroll-mt-20 content-center overflow-hidden bg-muted px-4 py-8 md:px-12 lg:order-1 lg:py-10">
        <div className="relative mx-auto w-full max-w-[34rem]">
          {/* The rest of the paper: two sheets under the one being read. */}
          <span aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 rotate-[1.2deg] rounded-xs bg-[color-mix(in_oklab,var(--paper)_62%,var(--muted))] shadow-raised" />
          <span aria-hidden="true" className="absolute inset-0 translate-x-1.5 translate-y-1.5 rotate-[0.5deg] rounded-xs bg-[color-mix(in_oklab,var(--paper)_82%,var(--muted))] shadow-raised" />
          <PaperExcerpt key={key} excerpt={PASSAGES[key]} className="page-lay relative md:text-lg">
            {/* The trace: from the marked passage to the answer beside it. */}
            <span aria-hidden="true" className="absolute top-1/2 left-[calc(100%+0.75rem)] hidden w-[60rem] lg:block">
              <span className="absolute -top-1 left-0 size-2 rounded-full bg-primary" />
              <span className="trace-in block h-[1.5px] bg-primary" />
            </span>
          </PaperExcerpt>
        </div>
        {/* Every passage the model was given for this answer, in the paper's own order. */}
        <p className="m-0 mt-10 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-2 type-meta text-muted-foreground">
          <span className="mr-2">
            Given {given.length} passages, cited {given.filter((s) => s.cited).length}
          </span>
          {[...given]
            .sort((a, b) => a.start_page - b.start_page || a.start_offset - b.start_offset)
            .map((s) => (
              <span key={s.number} className={cn('rounded-xs px-1.5 py-0.5', s.cited ? 'bg-highlight text-highlight-foreground' : 'text-subtle-foreground ring-1 ring-border ring-inset')}>
                {s.page_label}
              </span>
            ))}
        </p>
      </div>

      <div className="order-1 border-b border-border lg:order-2 lg:h-[37rem] lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-l">
        <fieldset className="m-0 min-w-0 border-0 border-b border-solid border-border p-4 md:p-5">
          <legend className="float-left mb-2 p-0 type-meta text-subtle-foreground">Ask the paper</legend>
          <div className="clear-both grid gap-1">
            {RECORDED_ANSWERS.map((answer, i) => (
              <label
                key={answer.question}
                className={cn(
                  'cursor-pointer rounded-sm px-3 py-2 type-body transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring',
                  i === question ? 'bg-card font-semibold text-foreground shadow-raised' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <input type="radio" name="landing-question" checked={i === question} onChange={() => ask(i)} className="sr-only" />
                {answer.question}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="p-4 md:p-5">
          <h3 className="sr-only">Answer</h3>
          <AnswerView key={question} answer={RECORDED_ANSWERS[question]} onOpenSource={openSource} />
        </div>
      </div>
    </div>
  )
}
