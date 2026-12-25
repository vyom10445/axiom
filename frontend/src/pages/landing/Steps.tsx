import { STAGES } from '@/app/modules'
import { Reveal } from './Reveal'
import { StepDrawing } from './StepDrawing'

/** What happens at each of the app's four stages, and one real trace it leaves. */
const STEPS: Record<string, { text: string; trace: React.ReactNode }> = {
  collect: {
    text: 'Search OpenAlex or arXiv, or upload a PDF. Papers you already have are marked.',
    trace: (
      <>
        <span className="block text-foreground">Attention Is All You Need</span>
        Vaswani and 7 more, 2017. In your library
      </>
    ),
  },
  understand: {
    text: 'Ask one paper a question, or compare up to five. Statements point to their passages.',
    trace: (
      <>
        <span className="block text-foreground">One machine with 8 NVIDIA P100 GPUs</span>
        From page 7
      </>
    ),
  },
  create: {
    text: 'Look for what the papers leave open. Explore an idea visually, or test it with runs.',
    trace: (
      <>
        <span className="block text-foreground">15 runs, one best recorded</span>
        Three optimizers at five learning rates
      </>
    ),
  },
  orchestrate: {
    text: 'Let one workflow read a workspace’s papers together and write a cited synthesis.',
    trace: (
      <>
        <span className="block text-foreground">7 supported sentences</span>
        From 10 checked statements in 4 papers
      </>
    ),
  },
}

export function Steps() {
  return (
    <ol role="list" className="m-0 grid list-none gap-10 p-0 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0">
      {STAGES.map((stage, i) => (
        <li key={stage.id} className="min-w-0 border-t border-input lg:pr-8">
          <Reveal delay={i * 70} className="grid h-full grid-rows-[auto_1fr_auto]">
            {/* The mark on the line: where this stage begins. */}
            <span aria-hidden="true" className="-mt-[4.5px] block size-2 rounded-full bg-foreground" />
            <div>
              <StepDrawing stage={stage.id} className="mt-9" />
              <h3 className="mt-8 mb-0 font-gallery text-3xl text-foreground">{stage.name}</h3>
              <p className="mt-3 mb-0 max-w-[19rem] type-lead text-pretty text-muted-foreground">{STEPS[stage.id].text}</p>
            </div>
            <p className="mt-8 mb-0 type-body text-subtle-foreground">{STEPS[stage.id].trace}</p>
          </Reveal>
        </li>
      ))}
    </ol>
  )
}
