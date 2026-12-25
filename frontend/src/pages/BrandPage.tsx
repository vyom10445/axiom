import { Link } from 'react-router'
import { MODULES, STAGE_STYLES, STAGES } from '@/app/modules'
import { AxiomMark, Wordmark } from '@/components/brand/AxiomMark'
import { STROKE, TURNSTILE } from '@/components/brand/mark'
import { TracedClaim } from '@/components/brand/TracedClaim'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'

// Development-only reference page (registered only when import.meta.env.DEV):
// Axiom's identity, and how it carries across the public site and the app.
// Rules and reasons: docs/DESIGN_SYSTEM.md, "Brand".

/** Verbatim from the abstract of Vaswani et al., 2017 (arXiv:1706.03762). */
const ATTENTION = {
  claim: 'The Transformer drops recurrence and relies on attention alone.',
  passage: {
    before: 'The best performing models also connect the encoder and decoder through an attention mechanism.',
    marked: 'We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
  },
  source: 'Attention Is All You Need, page 1',
}

const COLOR_JOBS = [
  { name: 'Ink', swatch: 'bg-foreground', job: 'The logo and everything you read.' },
  { name: 'Planes', swatch: 'bg-card shadow-raised', job: 'Chassis, sheet, raised. Depth instead of boxes.' },
  { name: 'Signal', swatch: 'bg-primary', job: 'A link, what is selected, or a line that leads to a source.' },
  { name: 'Highlighter', swatch: 'bg-highlight', job: 'Evidence: a passage someone marked. Never a button or a background.' },
]

export function BrandPage() {
  useDocumentTitle('Brand')
  return (
    <div className="w-full max-w-page px-5 py-8 md:px-10 md:py-12">
      <PageHeader
        title="Brand"
        description="One identity for the public site and the app. Visible in development only."
        actions={
          <Button asChild>
            <Link to="/design-system">Design system</Link>
          </Button>
        }
      />

      <Section title="The mark" note="In logic, ⊢ means “derivable”. With nothing on its left it states an axiom: something you can start from. Add one stroke and it becomes an A.">
        <div className="grid items-end gap-10 sm:grid-cols-[repeat(3,auto)_1fr]">
          <Piece label="The turnstile" paths={[TURNSTILE]} />
          <Piece label="One stroke" paths={[STROKE]} />
          <Piece label="The mark" paths={[STROKE, TURNSTILE]} />
          <div className="flex items-end gap-5 text-foreground sm:justify-self-end">
            <AxiomMark className="size-12" />
            <AxiomMark className="size-6" />
            <AxiomMark className="size-4" />
            <span className="grid size-12 place-items-center rounded-md bg-foreground text-background">
              <AxiomMark className="size-8" />
            </span>
          </div>
        </div>
        <div className="mt-12 flex flex-wrap items-center gap-x-12 gap-y-6">
          <Wordmark className="text-5xl" />
          <Wordmark className="text-2xl" />
          <Wordmark />
        </div>
      </Section>

      <Section title="Type" note="Schibsted Grotesk speaks, Atkinson Hyperlegible explains. Large type gets lighter and tighter; one hero line per public page.">
        <p className="m-0 type-hero text-foreground">Every claim, traced to its page</p>
        <p className="mt-6 mb-0 max-w-reading text-xl text-muted-foreground">
          Atkinson keeps look-alike characters apart, so identifiers, parameters and citations read correctly: Il1, O0, 3e-4.
        </p>
      </Section>

      <Section title="The trace" note="The signature. A claim, a line, and the passage it rests on. Only real quotations, one per page.">
        <TracedClaim {...ATTENTION} />
      </Section>

      <Section title="Color" note="Each color has one job. The four stage hues belong to the modules and never decorate a public page.">
        <ul className="m-0 grid list-none gap-x-8 gap-y-6 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {COLOR_JOBS.map((c) => (
            <li key={c.name}>
              <span className={cn('mb-3 block h-16 rounded-sm', c.swatch)} />
              <span className="block type-subheading text-foreground">{c.name}</span>
              <span className="block type-body text-muted-foreground">{c.job}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Where it appears" note="Composition sketches, not working screens. The same planes, type and components, with the volume turned down as you move from the public site into the work.">
        <div className="grid gap-x-8 gap-y-10 lg:grid-cols-2">
          <Sketch title="Landing page" note="Loudest. Left-aligned hero on the chassis; the trace leads down into the page.">
            <LandingSketch />
          </Sketch>
          <Sketch title="Sign in" note="Quiet. The form on the sheet, one traced claim on the chassis beside it.">
            <SignInSketch />
          </Sketch>
          <Sketch title="Onboarding" note="The trace becomes the progress line: three real actions, in order.">
            <OnboardingSketch />
          </Sketch>
          <Sketch title="Application" note="Quietest. The logo and the type; stage hues take over as the wayfinding.">
            <AppSketch />
          </Sketch>
        </div>
      </Section>
    </div>
  )
}

function Section({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border py-14">
      <h2 className="m-0 type-heading text-foreground">{title}</h2>
      <p className="mt-1 mb-10 max-w-reading type-body text-muted-foreground">{note}</p>
      {children}
    </section>
  )
}

function Piece({ label, paths }: { label: string; paths: string[] }) {
  return (
    <figure className="m-0">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="-ml-4 size-32 text-foreground">
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
      <figcaption className="type-meta text-muted-foreground">{label}</figcaption>
    </figure>
  )
}

const SKETCH_W = 1120
const SKETCH_H = 700

/** A page drawn at full size and scaled to fit, so its proportions are the real ones. Not interactive. */
function Sketch({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  return (
    <figure className="m-0 min-w-0">
      <div ref={ref} inert aria-hidden="true" className="relative overflow-hidden rounded-md bg-background shadow-raised" style={{ aspectRatio: `${SKETCH_W} / ${SKETCH_H}` }}>
        <div className="absolute top-0 left-0 origin-top-left" style={{ width: SKETCH_W, height: SKETCH_H, scale: width / SKETCH_W }}>
          {children}
        </div>
      </div>
      <figcaption className="mt-3">
        <span className="block type-subheading text-foreground">{title}</span>
        <span className="block type-body text-muted-foreground">{note}</span>
      </figcaption>
    </figure>
  )
}

function LandingSketch() {
  return (
    <div className="px-14 pt-8">
      <div className="flex items-center justify-between">
        <Wordmark className="text-xl" />
        <Button variant="secondary">Open Axiom</Button>
      </div>
      <p className="mt-16 mb-0 max-w-[13ch] type-hero text-foreground">Every claim, traced to its page</p>
      <p className="mt-6 mb-7 max-w-[36rem] text-xl text-muted-foreground">Read papers, compare them and find open questions, with the evidence one click away.</p>
      <Button variant="primary" size="lg">Open Axiom</Button>
      <div className="mt-16">
        <TracedClaim {...ATTENTION} />
      </div>
    </div>
  )
}

function SignInSketch() {
  return (
    <div className="grid h-full grid-cols-[27rem_1fr] p-2">
      <div className="flex flex-col rounded-lg bg-sheet-lit p-12 shadow-sheet">
        <Wordmark className="text-xl" />
        <div className="my-auto grid gap-5">
          <p className="m-0 type-title text-foreground">Sign in</p>
          <div className="grid gap-1.5">
            <Label>Email</Label>
            <Input readOnly placeholder="you@university.edu" />
          </div>
          <div className="grid gap-1.5">
            <Label>Password</Label>
            <Input readOnly type="password" />
          </div>
          <Button variant="primary" size="lg">Sign in</Button>
        </div>
      </div>
      <div className="self-center px-14">
        <TracedClaim {...ATTENTION} />
      </div>
    </div>
  )
}

const FIRST_STEPS = ['Add a paper', 'Ask it a question', 'Follow the answer to its page']

function OnboardingSketch() {
  return (
    <div className="h-full p-2">
      <div className="h-full rounded-lg bg-sheet-lit p-14 shadow-sheet">
        <Wordmark className="text-xl" />
        <ol className="mt-24 mb-0 grid list-none gap-0 p-0">
          {FIRST_STEPS.map((step, i) => (
            <li key={step} className="relative grid grid-cols-[3.5rem_1fr] pb-14">
              {i < FIRST_STEPS.length - 1 && <span className={cn('absolute top-6 bottom-[-1.25rem] left-[5px] w-[1.5px]', i === 0 ? 'bg-primary' : 'bg-border')} />}
              <span className={cn('relative mt-4 size-3 rounded-full', i < 2 ? 'bg-primary' : 'bg-input')} />
              <span className={cn('type-display', i === 1 ? 'text-foreground' : 'text-subtle-foreground')}>{step}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function AppSketch() {
  return (
    <div className="grid h-full grid-cols-[15.5rem_1fr]">
      <div className="px-5 pt-5">
        <Wordmark />
        <div className="mt-8 grid gap-5">
          {STAGES.map((stage) => (
            <div key={stage.id} className="grid gap-2.5">
              <span className="type-meta text-subtle-foreground">{stage.name}</span>
              {MODULES.filter((m) => m.stage === stage.id).map((m) => (
                <span key={m.id} className="flex items-center gap-2.5 type-body text-muted-foreground">
                  <m.icon className={cn('size-4', STAGE_STYLES[stage.id].text)} /> {m.name}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="py-2 pr-2">
        <div className="h-full rounded-lg bg-sheet-lit p-14 shadow-sheet">
          <p className="m-0 type-title text-foreground">Research Library</p>
          <p className="mt-3 mb-0 max-w-reading type-lead text-muted-foreground">Every paper you work with, kept in one place.</p>
        </div>
      </div>
    </div>
  )
}
