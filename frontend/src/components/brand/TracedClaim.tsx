type TracedClaimProps = {
  /** The statement, in Axiom's words. */
  claim: string
  /** The source's own words around the evidence, verbatim. Before and after are optional context. */
  passage: { before?: string; marked: string; after?: string }
  /** Where it is: title and page. */
  source: string
}

/**
 * The brand's signature: a claim, a line, and the passage it rests on, marked on
 * the paper. It shows what Axiom does, so it may only hold real quotations from
 * real papers. The mark sweeps in once (index.css, mark-sweep); under reduced
 * motion it is simply there.
 */
export function TracedClaim({ claim, passage, source }: TracedClaimProps) {
  return (
    <figure className="m-0 grid">
      <figcaption className="type-title text-balance text-foreground">
        {claim}
      </figcaption>
      {/* The trace: leaves the claim, turns once, and arrives at the marked passage. */}
      <div className="grid grid-cols-[1.25rem_1fr] md:grid-cols-[3rem_1fr]">
        <span aria-hidden="true" className="relative mt-4 mb-12 ml-1 rounded-bl-md border-b-[1.5px] border-l-[1.5px] border-primary">
          <span className="absolute -top-1 -left-[4.75px] size-2 rounded-full bg-primary" />
        </span>
        <div className="mt-8 rounded-xs bg-paper px-5 py-5 shadow-raised md:px-8 md:py-7">
          <blockquote className="m-0 text-base text-pretty text-paper-foreground md:text-lg">
            {passage.before} <span className="mark-sweep">{passage.marked}</span> {passage.after}
          </blockquote>
          <cite className="mt-4 block type-meta text-paper-foreground not-italic">{source}</cite>
        </div>
      </div>
    </figure>
  )
}
