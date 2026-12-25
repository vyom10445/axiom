import { Menu, X } from 'lucide-react'
import { lazy, useEffect, useState } from 'react'
import { Link, useNavigationType } from 'react-router'
import { APP_HOME, MODULES } from '@/app/modules'
import { Wordmark } from '@/components/brand/AxiomMark'
import { ThemeToggle } from '@/components/navigation/ThemeToggle'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { Journey } from './Journey'
import { PaperExcerpt } from './PaperExcerpt'
import { Showcase } from './Showcase'
import { WhenNear } from './WhenNear'

const GraphDemo = lazy(() => import('./GraphDemo'))
const AttentionDemo = lazy(() => import('./AttentionDemo'))
const RunsDemo = lazy(() => import('./RunsDemo'))

const REPOSITORY = 'https://github.com/vyom10445/axiom'
const CONTAINER = 'mx-auto w-full max-w-page px-5 md:px-10'
const LINK = 'rounded-xs text-muted-foreground no-underline transition-colors hover:text-foreground'

/**
 * `/`: the public page. It shows Axiom by running pieces of it: the app's own components,
 * on recorded real results (./recorded) or computed in the browser. It never calls the
 * API, so it works for a visitor with no account and spends no AI quota.
 * Accounts arrive in Session 5.6: until then there is no "Sign in", and "Get started"
 * opens the app.
 */
export function LandingPage() {
  const arrivedBy = useNavigationType()
  useEffect(() => {
    document.title = 'Axiom: research, traced to its source'
  }, [])
  // This page scrolls the window; the app's pages scroll inside their sheet. Start at the
  // top when a link leads here or away, but leave reloads and #anchors to the browser.
  useEffect(() => {
    if (arrivedBy === 'PUSH' && !window.location.hash) window.scrollTo(0, 0)
    return () => window.scrollTo(0, 0)
  }, [arrivedBy])

  return (
    <TooltipProvider>
      <a
        href="#main"
        className="fixed top-2 left-2 z-50 -translate-y-16 rounded-sm bg-primary px-3 py-2 type-subheading text-primary-foreground no-underline transition-transform focus-visible:translate-y-0"
      >
        Skip to content
      </a>
      <Header />
      <main id="main" tabIndex={-1} className="overflow-x-clip focus:outline-none">
        <div className={cn(CONTAINER, 'pt-14 md:pt-24')}>
          <h1 className="m-0 max-w-[12ch] type-hero text-foreground sm:max-w-none">
            Every claim, <br className="hidden sm:block" />
            traced to its page
          </h1>
          <p className="mt-6 mb-0 max-w-[38rem] text-lg text-pretty text-muted-foreground md:mt-8 md:text-xl">
            Axiom is one place to find papers, read them closely, compare what they say, explore the ideas behind them and run experiments. When its AI tells you something, it shows you where that came from.
          </p>
          <div className="mt-8 mb-14 flex flex-wrap gap-3 md:mb-20">
            <Button asChild variant="primary" size="lg">
              <Link to={APP_HOME}>Get started</Link>
            </Button>
            <Button asChild size="lg">
              <a href="#product">See the product</a>
            </Button>
          </div>
          <Showcase />
        </div>

        <section aria-labelledby="journey-title" className={cn(CONTAINER, 'py-section')}>
          <h2 id="journey-title" className="m-0 mb-14 max-w-[18ch] type-display text-balance text-foreground md:mb-20">
            Ten modules, one line of work
          </h2>
          <Journey />
        </section>

        <div id="features" className="scroll-mt-16 bg-sheet shadow-sheet">
          <DiscoverySection />
          <EvidenceSection />
          <ConnectionsSection />
          <LearningSection />
          <ExperimentSection />
        </div>

        <section aria-labelledby="start-title" className={cn(CONTAINER, 'py-section')}>
          <h2 id="start-title" className="m-0 type-display text-foreground">
            Start with one paper
          </h2>
          <p className="mt-6 mb-8 max-w-[34rem] text-lg text-pretty text-muted-foreground md:text-xl">Upload a PDF or save one from arXiv, then ask it the question you opened it for.</p>
          <Button asChild variant="primary" size="lg">
            <Link to={APP_HOME}>Get started</Link>
          </Button>
        </section>
      </main>
      <Footer />
    </TooltipProvider>
  )
}

function Header() {
  const [open, setOpen] = useState(false)
  const links = (
    <>
      <a href="#product" className={LINK} onClick={() => setOpen(false)}>
        Product
      </a>
      <a href="#features" className={LINK} onClick={() => setOpen(false)}>
        Features
      </a>
      <Link to="/visual-lab" className={LINK}>
        Visual Lab
      </Link>
      <a href={`${REPOSITORY}#readme`} className={LINK}>
        Documentation
      </a>
    </>
  )
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background">
      <div className={cn(CONTAINER, 'flex h-14 items-center gap-8')}>
        <Link to="/" aria-label="Axiom, home" className="rounded-sm no-underline">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="hidden gap-6 type-body md:flex">
          {links}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Button asChild variant="primary">
            <Link to={APP_HOME}>Get started</Link>
          </Button>
          <Button variant="ghost" size="icon" className="md:hidden" aria-expanded={open} aria-controls="landing-menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((o) => !o)}>
            {open ? <X /> : <Menu />}
          </Button>
        </div>
      </div>
      {open && (
        <nav id="landing-menu" aria-label="Main" className="grid gap-4 border-t border-border px-5 py-5 type-lead md:hidden">
          {links}
        </nav>
      )}
    </header>
  )
}

function SectionText({ id, title, children, className }: { id: string; title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <h2 id={id} className="m-0 max-w-[20ch] type-title text-balance text-foreground">
        {title}
      </h2>
      <p className="mt-4 mb-0 max-w-[34rem] type-lead text-pretty text-muted-foreground">{children}</p>
    </div>
  )
}

/** The first results of a real arXiv title search, 25 December 2026, in arXiv's order. */
const SEARCH = [
  { id: '1706.03762', title: 'Attention Is All You Need', authors: 'Ashish Vaswani, Noam Shazeer, Niki Parmar and 5 more', year: 2017, saved: true },
  { id: '2104.04692', title: 'Not All Attention Is All You Need', authors: 'Hongqiu Wu, Hai Zhao, Min Zhang', year: 2021 },
  { id: '2501.06425', title: 'Tensor Product Attention Is All You Need', authors: 'Yifan Zhang, Yifeng Liu, Huizhuo Yuan and 4 more', year: 2025 },
  { id: '2501.05730', title: 'Element-wise Attention Is All You Need', authors: 'Guoxin Feng', year: 2025 },
  { id: '2501.09166', title: 'Attention is All You Need Until You Need Retention', authors: 'M. Murat Yaslioglu', year: 2025 },
]

function DiscoverySection() {
  return (
    <section aria-labelledby="discovery-title" className={cn(CONTAINER, 'grid gap-10 py-section lg:grid-cols-[1fr_1.35fr] lg:gap-16')}>
      <SectionText id="discovery-title" title="Find the one you meant">
        Search OpenAlex or arXiv. Axiom marks the papers already in your library, saves new ones with their details, and their PDF when a free copy exists, and keeps them in workspaces.
      </SectionText>
      <figure className="m-0">
        <p className="m-0 mb-3 rounded-sm border border-input bg-card px-3 py-2.5 type-lead text-foreground">attention is all you need</p>
        <ol role="list" className="m-0 list-none divide-y divide-border p-0">
          {SEARCH.map((paper) => (
            <li key={paper.id} className="flex items-baseline justify-between gap-4 py-3.5">
              <div className="min-w-0">
                <a href={`https://arxiv.org/abs/${paper.id}`} className="rounded-xs type-lead font-semibold text-foreground no-underline hover:underline">
                  {paper.title}
                </a>
                <p className="m-0 type-body text-muted-foreground">
                  {paper.authors}, {paper.year}
                </p>
              </div>
              {paper.saved && <span className="shrink-0 type-meta text-stage-collect">In your library</span>}
            </li>
          ))}
        </ol>
        <figcaption className="mt-3 type-meta text-subtle-foreground">The first five of 71 results from arXiv, searched by title through Axiom on 25 December 2026.</figcaption>
      </figure>
    </section>
  )
}

function EvidenceSection() {
  return (
    <section aria-labelledby="evidence-title" className="border-t border-border">
      <div className={cn(CONTAINER, 'py-section')}>
        <SectionText id="evidence-title" title="Compare papers without losing who said what">
          Axiom reads each paper into its problem, methods, data, findings and limitations. A comparison then has to cite every paper it speaks for.
        </SectionText>
        <figure className="m-0 mt-14">
          <p className="m-0 max-w-[44rem] font-display text-2xl font-semibold text-balance text-foreground">
            “Paper A and Paper C both evaluate their translation models on the WMT 2014 English-to-French dataset.”
          </p>
          <div aria-hidden="true" className="ml-1 h-8 w-[1.5px] bg-primary" />
          <div className="relative grid gap-4 pt-6 md:grid-cols-2 md:gap-6">
            <span aria-hidden="true" className="absolute top-0 left-1 h-6 w-[calc(50%+0.75rem)] rounded-tr-md border-primary md:border-t-[1.5px] md:border-r-[1.5px]" />
            <span aria-hidden="true" className="absolute top-0 left-1 h-6 w-[1.5px] bg-primary" />
            <PaperExcerpt
              excerpt={{
                section: 'Paper A',
                marked: 'We evaluate the proposed approach on the task of English-to-French translation. We use the bilingual, parallel corpora provided by ACL WMT ’14.',
                source: 'Neural Machine Translation by Jointly Learning to Align and Translate, page 4',
              }}
            />
            <PaperExcerpt
              excerpt={{
                section: 'Paper C',
                marked: 'For English-French, we used the significantly larger WMT 2014 English-French dataset consisting of 36M sentences',
                after: 'and split tokens into a 32000 word-piece vocabulary [38].',
                source: 'Attention Is All You Need, page 7',
              }}
            />
          </div>
        </figure>
        <div className="mt-12 grid gap-x-10 gap-y-2 md:grid-cols-[12rem_1fr]">
          <p className="m-0 type-subheading text-warning">Set aside by Axiom</p>
          <div className="max-w-reading">
            <p className="m-0 type-lead text-muted-foreground">“Paper A and Paper C both aim to design and evaluate new neural network-based sequence transduction models specifically for machine translation tasks. (an interpretation, not stated)”</p>
            <p className="mt-2 mb-0 type-body text-foreground">The AI wrote this too, in the same comparison. It names two papers and cites only one, so it isn’t shown as a finding.</p>
          </div>
        </div>
      </div>
    </section>
  )
}

function ConnectionsSection() {
  return (
    <section aria-labelledby="connections-title" className="border-t border-border">
      <div className={cn(CONTAINER, 'py-section')}>
        <div className="mb-12 grid gap-10 lg:grid-cols-2 lg:gap-16">
          <SectionText id="connections-title" title="See what connects, and what’s missing">
            Citations, methods, datasets and authors become a graph you can explore. This one was built from four papers. Two papers are only joined directly when one cites the other.
          </SectionText>
          <div className="border-l-2 border-stage-create pl-5">
            <h3 className="m-0 type-heading text-foreground">A gap Axiom found in the same four papers</h3>
            <p className="mt-2 mb-0 type-lead text-muted-foreground">Can local and restricted attention mechanisms reduce computational complexity while maintaining translation and sequence transduction performance on large inputs?</p>
            <p className="mt-3 mb-0 type-body text-foreground">Stated by a paper: Attention Is All You Need, page 10. A gap describes the papers you chose, not the whole field.</p>
          </div>
        </div>
        <WhenNear className="min-h-[31rem] lg:min-h-[37rem]">
          <GraphDemo />
        </WhenNear>
      </div>
    </section>
  )
}

function LearningSection() {
  return (
    <section aria-labelledby="learning-title" className="border-t border-border">
      <div className={cn(CONTAINER, 'py-section')}>
        <SectionText id="learning-title" title="Take the idea apart" className="mb-14">
          Choose a word to see which others it attends to. The Visual Lab has five explorations like this, from gradient descent to a whole Transformer, and Axiom suggests one when a paper uses the idea.
        </SectionText>
        <WhenNear className="min-h-[24rem] md:min-h-[12rem]">
          <AttentionDemo />
        </WhenNear>
        <p className="mt-8 mb-0 max-w-reading type-meta text-subtle-foreground">
          A toy example with weights set by hand so each step can be checked, not a trained model.{' '}
          <Link to="/visual-lab/self-attention" className="rounded-xs text-primary no-underline hover:underline">
            See every query, key and value
          </Link>
        </p>
      </div>
    </section>
  )
}

/** The steps of a real workflow over the four papers, 24 December 2026. */
const WORKFLOW = [
  { step: 'Analyze four papers', result: 'Reused: all four analyses were current' },
  { step: 'Compare their findings and methods', result: 'Reused' },
  { step: 'Find recurring limitations and gaps', result: 'Reused' },
  { step: 'Write the synthesis', result: '7 supported sentences from 10 checked statements, with 1 AI request' },
]

function ExperimentSection() {
  return (
    <section aria-labelledby="experiment-title" className="border-t border-border">
      <div className={cn(CONTAINER, 'py-section')}>
        <SectionText id="experiment-title" title="Test it, then pull it together" className="mb-14">
          Record the runs you did elsewhere, or have Axiom run one of its built-in templates, and compare them on one chart. When a workspace is ready, one workflow carries its papers through to a synthesis.
        </SectionText>
        <div className="grid gap-14 lg:grid-cols-[1.35fr_1fr] lg:gap-16">
          <div className="min-w-0">
            <h3 className="m-0 mb-4 type-heading text-foreground">Three optimizers, one curved valley</h3>
            <WhenNear className="min-h-[24rem]">
              <RunsDemo />
            </WhenNear>
            <p className="m-0 mt-3 type-meta text-subtle-foreground">Real runs of Axiom’s gradient-descent template on the Rosenbrock function, 600 steps each. Axiom doesn’t run your own code.</p>
          </div>
          <div>
            <h3 className="m-0 mb-5 type-heading text-foreground">One workflow, four papers</h3>
            <ol role="list" className="m-0 grid list-none p-0">
              {WORKFLOW.map(({ step, result }, i) => (
                <li key={step} className="relative grid gap-0.5 pb-7 pl-7 last:pb-0">
                  {i < WORKFLOW.length - 1 && <span aria-hidden="true" className="absolute top-3 bottom-[-0.75rem] left-[3.25px] w-[1.5px] bg-border" />}
                  <span aria-hidden="true" className="absolute top-2 left-0 size-2 rounded-full bg-stage-orchestrate" />
                  <span className="type-lead font-semibold text-foreground">{step}</span>
                  <span className="type-body text-muted-foreground">{result}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="border-t border-border">
      <div className={cn(CONTAINER, 'grid gap-10 py-14 md:grid-cols-[1fr_auto_auto] md:gap-20')}>
        <div className="grid content-start gap-4">
          <Wordmark />
          <p className="m-0 max-w-[24rem] type-body text-muted-foreground">Axiom is in development. There are no accounts yet, and dashed links on the research map are still to be built.</p>
        </div>
        <nav aria-label="Modules">
          <h2 className="m-0 mb-3 type-subheading text-foreground">Modules</h2>
          <ul role="list" className="m-0 grid list-none gap-x-10 gap-y-2 p-0 type-body sm:grid-cols-2">
            {MODULES.map((m) => (
              <li key={m.id}>
                <Link to={m.path} className={LINK}>
                  {m.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Project">
          <h2 className="m-0 mb-3 type-subheading text-foreground">Project</h2>
          <ul role="list" className="m-0 grid list-none gap-2 p-0 type-body">
            <li>
              <a href={`${REPOSITORY}#readme`} className={LINK}>
                Documentation
              </a>
            </li>
            <li>
              <a href={REPOSITORY} className={LINK}>
                Source code
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  )
}
