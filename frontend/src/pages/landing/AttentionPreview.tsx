import { attend, embed, HEADS, SENTENCES, tokenize } from '@/features/visual-lab/viz/self-attention/math'
import { cn } from '@/lib/utils'

const words = SENTENCES.cat.split(' ')
const it = words.indexOf('it')
const row = attend(embed(tokenize(SENTENCES.cat)), HEADS.reference, { scaled: true, causal: false, sharpness: 1 }).weights[it]
const most = Math.max(...row)

/** Where "it" looks, from the Visual Lab's own math (toy weights, set by hand). */
export default function AttentionPreview() {
  return (
    <figure className="m-0 grid gap-5">
      <p className="m-0 flex flex-wrap items-start gap-x-3 gap-y-4 text-2xl">
        {words.map((word, i) => (
          <span key={i} className={cn('grid gap-2', i === it || row[i] === most ? 'text-foreground' : 'text-subtle-foreground')}>
            {word}
            {/* The height is the share: 96px would be all of the attention. */}
            <span aria-hidden="true" className="flex h-24 flex-col gap-1.5">
              <span className="block bg-foreground" style={{ height: `${Math.max(1, row[i] * 96)}px` }} />
              <span className="type-meta text-subtle-foreground">{Math.round(row[i] * 100)}%</span>
            </span>
          </span>
        ))}
      </p>
      <figcaption className="type-body text-subtle-foreground">What “it” attends to, in a toy example with weights set by hand.</figcaption>
    </figure>
  )
}
