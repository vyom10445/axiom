import { Menu, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useState } from 'react'
import { Link, useNavigationType } from 'react-router'
import { getModule, MODULES } from '@/app/modules'
import { SIGN_IN, SIGN_UP } from '@/app/session-path'
import { Wordmark } from '@/components/brand/AxiomMark'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { inviteCode } from '@/lib/invite'
import { REPOSITORY } from '@/lib/links'
import { cn } from '@/lib/utils'
import melencolia640avif from './art/melencolia-i-640.avif'
import melencolia640webp from './art/melencolia-i-640.webp'
import melencolia960avif from './art/melencolia-i-960.avif'
import melencolia960webp from './art/melencolia-i-960.webp'
import { AppScreen } from './AppScreen'
import { ExperimentWindow } from './ExperimentWindow'
import { Hands } from './Hands'
import { Instrument, InstrumentKey } from './Instrument'
import { ModuleGrid } from './ModuleGrid'
import { Plate, ProductWindow, Section, Title } from './parts'
import { ReaderDemo } from './ReaderDemo'
import { Reveal } from './Reveal'
import { RunHistory } from './RunHistory'
import { Steps } from './Steps'

const LINK = 'rounded-xs text-muted-foreground no-underline transition-colors hover:text-foreground'

/**
 * `/`: the public page, a dark gallery with the product running in it. The page has its own
 * surface (index.css, data-surface): the app's dark palette, with gesso links.
 *
 * It shows Axiom with the app's own components on recorded real results (./recorded). It
 * never calls the API, so it works for a visitor with no account and spends no AI quota.
 * So it can't know whether someone is signed in: /signin and /signup send them on to the app.
 */
export function LandingPage() {
  const arrivedBy = useNavigationType()
  // On <html>, so the area beyond the page and anything in a portal (tooltips) belong to it
  // too. index.html sets it before the first paint; this covers arriving by a link.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.surface = 'gallery'
    return () => {
      delete root.dataset.surface
    }
  }, [])
  useEffect(() => {
    document.title = 'Axiom: research, traced to its source'
  }, [])
  // An invite link opens this page first: keep its code for the sign-up form.
  useEffect(() => {
    inviteCode(new URLSearchParams(window.location.search).get('invite'))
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
        <Hero />

        <Section id="product" labelledBy="experiment-title">
          {/* Above the beads that pass on their way to the chart. */}
          <Reveal className="relative z-20 mb-12 grid gap-6 md:mb-16 lg:grid-cols-[1.5fr_1fr] lg:items-end lg:gap-16">
            <Title id="experiment-title" rest="Keep every result.">
              Change the settings.
            </Title>
            <Lead>You bring the question and draw the conclusion. Axiom runs the settings you queue, keeps every result and marks the best. These fifteen runs are real, replayed faster.</Lead>
          </Reveal>
          <Reveal>
            <ExperimentWindow />
          </Reveal>
        </Section>

        <Section id="how" labelledBy="steps-title" className="pt-0 md:pt-0">
          <Reveal>
            <Title id="steps-title" rest="One place for the work in between." className="mb-12 md:mb-16">
              From first paper to finished run.
            </Title>
          </Reveal>
          <Steps />
        </Section>

        <Section labelledBy="reader-title" className="pt-0 md:pt-0">
          <Reveal className="mb-12 grid gap-6 md:mb-16 lg:grid-cols-[1.5fr_1fr] lg:items-end lg:gap-16">
            <Title id="reader-title" rest="See the page.">
              Ask the paper.
            </Title>
            <Lead>Each answer is tied to the passages it came from. These are real answers about a real paper, recorded so you can try them here. Choose a numbered marker to see its passage.</Lead>
          </Reveal>
          <Reveal>
            <ProductWindow icon={getModule('reader').icon} title="Attention Is All You Need">
              <ReaderDemo />
            </ProductWindow>
          </Reveal>
        </Section>

        <HistorySection />

        <Section labelledBy="modules-title" className="pt-0 md:pt-0">
          <Reveal>
            <Title id="modules-title" rest="All in one place." className="mb-12 md:mb-16">
              Ten modules.
            </Title>
          </Reveal>
          <Reveal>
            <AppScreen />
          </Reveal>
          <Reveal>
            <ModuleGrid />
          </Reveal>
        </Section>

        <PrincipleSection />
        <Closing />
      </main>
      <Footer />
    </TooltipProvider>
  )
}

function Lead({ children }: { children: React.ReactNode }) {
  return <p className="m-0 max-w-[34rem] text-lg text-pretty text-muted-foreground">{children}</p>
}

function Header() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const links = (
    <>
      <a href="#product" className={LINK} onClick={close}>
        Product
      </a>
      <a href="#how" className={LINK} onClick={close}>
        How it works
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
      <div className="mx-auto flex h-16 w-full max-w-gallery items-center gap-10 px-5 md:px-10">
        <Link to="/" aria-label="Axiom, home" className="rounded-sm no-underline">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="hidden gap-7 type-body md:flex">
          {links}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {/* Narrower than 24rem, both buttons don't fit beside the logo: this one is in the menu. */}
          <Button asChild variant="ghost" className="max-[24rem]:hidden">
            <Link to={SIGN_IN}>Sign in</Link>
          </Button>
          <Button asChild>
            <Link to={SIGN_UP}>Create account</Link>
          </Button>
          <Button variant="ghost" size="icon" className="md:hidden" aria-expanded={open} aria-controls="landing-menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((o) => !o)}>
            {open ? <X /> : <Menu />}
          </Button>
        </div>
      </div>
      {open && (
        <nav id="landing-menu" aria-label="Main" className="grid gap-4 border-t border-border px-5 py-5 type-lead md:hidden">
          {links}
          <Link to={SIGN_IN} className={cn(LINK, 'min-[24rem]:hidden')}>
            Sign in
          </Link>
        </nav>
      )}
    </header>
  )
}

function Hero() {
  return (
    <div className="relative pt-12 md:pt-10">
      <div className="mx-auto grid w-full max-w-gallery justify-items-center px-5 text-center md:px-10">
        <h1 className="m-0 max-w-[21ch] type-gallery-hero text-foreground">Close the gap between question and evidence</h1>
        <p className="mt-6 mb-0 max-w-[36rem] text-lg text-balance text-muted-foreground md:text-xl">
          Find papers, question them and run experiments in one place. Answers lead back to the page they came from, and runs keep their settings and results.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild variant="primary" size="xl">
            <Link to={SIGN_UP}>Create an account</Link>
          </Button>
          <Button asChild variant="ghost" size="xl">
            <a href="#product">See it at work</a>
          </Button>
        </div>
      </div>
      <Hands enter gap="calc(var(--instrument) * 0.77)" arm="clamp(26rem, 52vw, 52.5rem)" alt="Two hands from Michelangelo’s Creation of Adam, reaching towards each other. Between them stands a bronze instrument of nested rings." className="hero-hands">
        <Instrument />
      </Hands>
      <div className="mx-auto grid w-full max-w-gallery justify-items-center gap-8 px-5 md:px-10">
        <InstrumentKey />
        <Plate number="I">Michelangelo, The Creation of Adam, c. 1512, detail</Plate>
      </div>
    </div>
  )
}

function HistorySection() {
  return (
    <Section
      labelledBy="history-title"
      className="grid gap-12 pt-0 md:pt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,38rem)] lg:items-center lg:gap-16"
    >
      <div className="grid gap-6 max-lg:order-1 lg:col-span-2">
        <Title id="history-title" rest="They are how you know where the edge is.">
          The runs that broke still count.
        </Title>
        <Lead>Momentum was the best optimizer here, and tripling its learning rate destroyed it. Axiom keeps both runs, with their settings and their log.</Lead>
      </div>
      <Reveal className="max-lg:order-3">
        <figure className="m-0 max-lg:max-w-[30rem] lg:-ml-10">
          <picture>
            <source type="image/avif" srcSet={`${melencolia640avif} 640w, ${melencolia960avif} 960w`} sizes="(min-width: 80rem) 36rem, (min-width: 64rem) 44vw, 30rem" />
            <img
              src={melencolia960webp}
              srcSet={`${melencolia640webp} 640w, ${melencolia960webp} 960w`}
              sizes="(min-width: 80rem) 36rem, (min-width: 64rem) 44vw, 30rem"
              width={960}
              height={760}
              alt="Dürer’s engraving of a winged figure sitting among measuring tools, head on hand, a compass idle in her lap."
              loading="lazy"
              className="block h-auto w-full"
            />
          </picture>
          <figcaption className="mt-2 grid gap-3 lg:pl-10">
            <p className="m-0 max-w-[24rem] font-gallery text-xl text-pretty text-muted-foreground">She has every instrument, and she is stuck. That is part of the work too.</p>
            <Plate number="II">Albrecht Dürer, Melencolia I, 1514, detail</Plate>
          </figcaption>
        </figure>
      </Reveal>
      <Reveal className="max-lg:order-2">
        <RunHistory />
      </Reveal>
    </Section>
  )
}

/** The page's one light room. The sentence is real output that Axiom refused to show as a finding. */
function PrincipleSection() {
  return (
    <div data-surface="ivory" className="bg-background text-foreground">
      <Section labelledBy="principle-title" className="grid gap-12 lg:grid-cols-[1fr_1.5fr] lg:gap-16">
        <h2 id="principle-title" className="m-0 type-gallery-title">
          No source, <br />
          no finding.
        </h2>
        <figure className="m-0">
          <blockquote className="m-0 font-gallery text-2xl text-pretty md:text-3xl">
            “<Named>Paper A</Named> and <Named>Paper C</Named> both aim to design and evaluate new neural network-based sequence transduction models specifically for machine translation tasks.”
          </blockquote>
          <figcaption className="mt-8 grid gap-2 border-t border-border pt-6 text-lg text-pretty text-muted-foreground">
            <span className="font-semibold text-foreground">Set aside by Axiom</span>
            Its AI wrote this while comparing three papers, and called it an interpretation. The sentence names two of them and cites only one, so it was kept apart and never shown as a finding.
          </figcaption>
        </figure>
      </Section>
    </div>
  )
}

function Named({ children }: { children: React.ReactNode }) {
  return <span className="underline decoration-1 underline-offset-[0.18em]">{children}</span>
}

function Closing() {
  return (
    <section aria-labelledby="start-title" className="relative py-section">
      <div className="relative z-10 mx-auto grid max-w-[34rem] justify-items-center px-5 text-center">
        <h2 id="start-title" className="m-0 type-gallery-title text-foreground">
          Start with a question
        </h2>
        <p className="mt-5 mb-8 text-lg text-balance text-muted-foreground">Upload a PDF or save one from arXiv, then ask it what you opened it for.</p>
        <Button asChild variant="primary" size="xl">
          <Link to={SIGN_UP}>Create an account</Link>
        </Button>
      </div>
      {/* One light leaves the hand that asks and reaches the other: the gap, crossed once. */}
      <Reveal className="closing-gap max-lg:mt-14 lg:absolute lg:inset-x-0 lg:top-1/2 lg:-mt-[min(12.65vw,12.75rem)]">
        <Hands gap="var(--gap-width)" arm="clamp(22rem, 52vw, 52.5rem)">
          <span aria-hidden="true" className="crossing">
            <span />
          </span>
        </Hands>
      </Reveal>
    </section>
  )
}

function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto grid w-full max-w-gallery gap-10 px-5 py-14 md:grid-cols-[1fr_auto] md:gap-x-20 md:px-10 lg:grid-cols-[1fr_auto_auto]">
        <div className="grid content-start gap-4 md:max-lg:col-span-2">
          <Wordmark />
          <p className="m-0 max-w-[24rem] type-body text-muted-foreground">
            Axiom is in development. It's open source, under the{' '}
            <a href={`${REPOSITORY}/blob/main/LICENSE`} className={cn(LINK, 'underline underline-offset-2')}>
              AGPL-3.0 licence
            </a>
            .
          </p>
          <p className="m-0 max-w-[24rem] type-body text-subtle-foreground">
            Art: Michelangelo, photographed by{' '}
            <a href="https://commons.wikimedia.org/wiki/File:%27Adam%27s_Creation_Sistine_Chapel_ceiling%27_by_Michelangelo_JBU33cut.jpg" className={cn(LINK, 'underline underline-offset-2')}>
              Jörg Bittner Unna
            </a>
            ; Dürer, from{' '}
            <a href="https://www.metmuseum.org/art/collection/search/336228" className={cn(LINK, 'underline underline-offset-2')}>
              The Metropolitan Museum of Art
            </a>
            . Public domain, cropped and regraded.
          </p>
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
