import { useMemo, useState } from 'react'
import { Segmented } from '@/components/ui/segmented'
import { attend, embed, type HeadId, HEADS, SENTENCES, tokenize } from '@/features/visual-lab/viz/self-attention/math'
import { cn } from '@/lib/utils'

const words = SENTENCES.cat.split(' ')
const vectors = embed(tokenize(SENTENCES.cat))
const HEAD_OPTIONS = (Object.keys(HEADS) as HeadId[]).map((id) => ({ value: id, label: HEADS[id].name }))

/** Self-attention as a sentence: choose a word and see where its attention goes. */
export default function AttentionDemo() {
  const [selected, setSelected] = useState(words.indexOf('it'))
  const [head, setHead] = useState<HeadId>('reference')
  const weights = useMemo(() => attend(vectors, HEADS[head], { scaled: true, causal: false, sharpness: 1 }).weights, [head])
  const row = weights[selected]

  return (
    <div className="grid gap-8">
      <div role="group" aria-label="Choose a word to see what it attends to" className="flex flex-wrap gap-x-1 gap-y-5 md:gap-x-2">
        {words.map((word, i) => {
          const percent = Math.round(row[i] * 100)
          return (
            <button
              key={i}
              type="button"
              aria-pressed={i === selected}
              aria-label={`${word}: gets ${percent}% of the attention of “${words[selected]}”`}
              onClick={() => setSelected(i)}
              className={cn('group grid cursor-pointer gap-1.5 rounded-sm px-1.5 pt-1 pb-1.5 text-left type-title transition-colors hover:bg-accent', i === selected ? 'text-primary' : 'text-foreground')}
            >
              {word}
              {/* The bar's height is the weight: 24px would be all of the attention. */}
              <span aria-hidden="true" className="flex h-6 items-start">
                <span className="w-full rounded-[1px] bg-data-1 transition-[height] duration-300" style={{ height: `${Math.max(1, row[i] * 24)}px` }} />
              </span>
              <span aria-hidden="true" className="type-meta tracking-normal text-muted-foreground">
                {percent}%
              </span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <Segmented legend="What this attention head looks for" name="landing-head" value={head} options={HEAD_OPTIONS} onChange={(v) => setHead(v as HeadId)} />
        <p role="status" className="m-0 max-w-[30rem] type-body text-muted-foreground">
          {HEADS[head].looksFor}
        </p>
      </div>
    </div>
  )
}
