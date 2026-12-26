import { ArrowRight } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { APP_HOME } from '@/app/modules'
import { type Experience, type OnboardingStep, useSession } from '@/app/session-context'
import { safeNext } from '@/app/session-path'
import { Wordmark } from '@/components/brand/AxiomMark'
import { Toaster } from '@/components/feedback/Toaster'
import { Button } from '@/components/ui/button'
import { Field, FormError } from '@/features/auth/fields'
import { type ProfileChanges, updateProfile } from '@/features/profile/api'
import { addInterests } from '@/features/profile/interests'
import { ExperienceField, InterestsField } from '@/features/profile/ProfileFields'
import { listWorkspaces } from '@/features/workspaces/api'
import { WorkspaceComposer } from '@/features/workspaces/WorkspaceComposer'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'

const STEPS: { id: OnboardingStep; title: string; short: string }[] = [
  { id: 'name', title: 'Welcome to Axiom', short: 'Your name' },
  { id: 'interests', title: 'What do you work on?', short: 'Your interests' },
  { id: 'workspace', title: 'Name your first workspace', short: 'First workspace' },
  { id: 'start', title: 'Start with one paper', short: 'Where to start' },
]

const HOW_IT_WORKS = [
  { title: 'Add a paper', text: 'Upload a PDF, or save one from OpenAlex or arXiv.' },
  { title: 'Ask it a question', text: 'Open it in the Reader and ask in your own words.' },
  { title: 'Follow the answer to its page', text: 'Each citation opens the page it came from, so you can check it yourself.' },
]

/** The first thing to do, from the two optional answers. Without them: add a paper. */
function suggestion(experience: Experience | null, interests: string[]): { label: string; to: string } {
  if (experience === 'new') return { label: 'Explore an idea in Visual Lab', to: '/visual-lab' }
  if (experience !== 'regular' && interests.length > 0) return { label: `Find papers on ${interests[0]}`, to: `/discovery?q=${encodeURIComponent(interests[0])}` }
  return { label: 'Add your first paper', to: '/library' }
}

const fetchLatestWorkspace = (signal: AbortSignal) => listWorkspaces(signal, { limit: 1 })

/**
 * /welcome: four short steps for a new account. SessionGate opens it until the user has
 * finished or skipped it; only the name has to be there, and sign-up already asked for it.
 *
 * Each step is saved when it's left, together with the step to come back to, so closing the
 * browser (or changing to another) loses at most what was being typed. The workspace is made
 * by the Workspace module's own form and endpoint.
 */
export function WelcomePage() {
  useDocumentTitle('Welcome')
  const { user, updateUser } = useSession()
  const navigate = useNavigate()
  const next = safeNext(useSearchParams()[0].get('next'))
  // Read once: finishing here navigates by itself, to a better place than this.
  const [alreadyDone] = useState(user.onboarding_completed_at !== null)

  const [step, setStep] = useState<OnboardingStep>(user.onboarding_step)
  const [name, setName] = useState(user.display_name)
  const [interests, setInterests] = useState(user.research_interests)
  const [draft, setDraft] = useState('')
  const [experience, setExperience] = useState(user.experience)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const workspaces = useApiQuery(fetchLatestWorkspace)
  const workspace = workspaces.status === 'success' ? workspaces.data.items[0] : undefined

  const index = STEPS.findIndex((s) => s.id === step)

  // Take the reader to the new step: focus its heading, which also reads it aloud.
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    heading.current?.focus()
  }, [step])

  const save = useCallback(
    async (changes: ProfileChanges, then: () => void) => {
      setSaving(true)
      setError(null)
      try {
        updateUser(await updateProfile(changes))
        then()
      } catch (failure) {
        setError(failure instanceof ApiError ? failure : new ApiError(String(failure), 0))
      } finally {
        setSaving(false)
      }
    },
    [updateUser],
  )

  if (alreadyDone) return <Navigate replace to={next} />

  const goTo = (to: OnboardingStep, changes: ProfileChanges = {}) => save({ ...changes, onboarding_step: to }, () => setStep(to))
  const finish = (to: string) => save({ onboarding_completed: true }, () => void navigate(to, { replace: true }))

  const suggested = suggestion(user.experience, user.research_interests)
  const elsewhere =
    next !== APP_HOME
      ? { label: 'Go to the page you opened', to: next }
      : workspace
        ? { label: `Open ${workspace.name}`, to: `/workspace/${workspace.id}` }
        : { label: 'Go to the dashboard', to: APP_HOME }

  const summary: Record<OnboardingStep, string> = {
    name: user.display_name,
    interests: user.research_interests.join(', ') || 'Skipped',
    workspace: workspace?.name ?? 'Skipped',
    start: '',
  }

  return (
    <Toaster>
      <div className="min-h-dvh bg-background md:p-2">
        <main className="min-h-dvh bg-sheet-lit px-5 py-6 shadow-sheet md:min-h-[calc(100dvh-1rem)] md:rounded-lg md:px-14 md:py-10">
          <header className="flex items-center justify-between gap-4">
            <Wordmark className="text-xl" />
            {step !== 'start' && (
              <Button variant="ghost" disabled={saving} onClick={() => finish(next)}>
                Skip setup
              </Button>
            )}
          </header>

          {/* The trace is the progress line: solid as far as you've come. */}
          <ol className="mt-12 mb-0 max-w-[48rem] list-none p-0 md:mt-20">
            {STEPS.map((s, i) => {
              const current = i === index
              const done = i < index
              return (
                <li key={s.id} aria-current={current ? 'step' : undefined} data-step={s.id} className="relative grid grid-cols-[2rem_1fr] pb-9 md:grid-cols-[3.5rem_1fr]">
                  {i < STEPS.length - 1 && <span aria-hidden="true" className={cn('absolute left-[5px] w-[1.5px]', current ? 'top-7 md:top-9' : 'top-4', STEPS[i + 1].id === step ? '-bottom-5 md:-bottom-7' : '-bottom-1', done ? 'bg-primary' : 'bg-border')} />}
                  <span aria-hidden="true" className={cn('relative size-3 rounded-full', current ? 'mt-4 md:mt-6' : 'mt-1.5', done || current ? 'bg-primary' : 'bg-input')} />
                  {current ? (
                    <div className="min-w-0">
                      <h1 ref={heading} tabIndex={-1} className="m-0 type-display text-balance text-foreground focus:outline-none">
                        {s.title}
                      </h1>
                      <div className="mt-6 grid grid-cols-1 max-w-[36rem] gap-7">
                        {error && <FormError>{error.isNetworkError ? `${error.message}. Nothing was lost: try again.` : error.message}</FormError>}

                        {step === 'name' && (
                          <form
                            className="grid grid-cols-1 gap-7"
                            onSubmit={(event) => {
                              event.preventDefault()
                              if (name.trim()) void goTo('interests', { display_name: name })
                            }}
                          >
                            <Lead>Axiom keeps your papers, the questions you ask them and your experiments in one place. First, a few short questions. Only your name is needed.</Lead>
                            <Field label="What should Axiom call you?" name="name" autoComplete="name" maxLength={120} value={name} onValueChange={setName} error={name.trim() ? undefined : 'Enter a name.'} />
                            <Actions>
                              <Button type="submit" variant="primary" size="lg" loading={saving}>
                                Continue
                              </Button>
                            </Actions>
                          </form>
                        )}

                        {step === 'interests' && (
                          <form
                            className="grid grid-cols-1 gap-7"
                            onSubmit={(event) => {
                              event.preventDefault()
                              const all = addInterests(interests, draft)
                              setInterests(all)
                              setDraft('')
                              void goTo('workspace', { research_interests: all, experience })
                            }}
                          >
                            <InterestsField value={interests} onChange={setInterests} draft={draft} onDraftChange={setDraft} />
                            <ExperienceField value={experience} onChange={setExperience} />
                            <Actions>
                              <Button type="submit" variant="primary" size="lg" loading={saving}>
                                Continue
                              </Button>
                              <Button size="lg" variant="ghost" type="button" disabled={saving} onClick={() => goTo('workspace')}>
                                Skip this step
                              </Button>
                            </Actions>
                          </form>
                        )}

                        {step === 'workspace' && (
                          <>
                            <Lead>A workspace gathers the papers for one research question. You can make more later, and rename or delete any of them.</Lead>
                            {workspace ? (
                              <p className="m-0 type-body text-foreground">
                                You have a workspace: <span className="font-semibold">{workspace.name}</span>.
                              </p>
                            ) : (
                              <WorkspaceComposer
                                onCreated={(created) => {
                                  // Loading or failed, there's no list to add to: ask for it again.
                                  if (workspaces.status === 'success') workspaces.setData((list) => ({ ...list, items: [created], total: 1 }))
                                  else workspaces.reload()
                                  void goTo('start')
                                }}
                              />
                            )}
                            <Actions>
                              <Button size="lg" variant={workspace ? 'primary' : 'secondary'} loading={saving} onClick={() => goTo('start')}>
                                {workspace ? 'Continue' : 'Skip this step'}
                              </Button>
                            </Actions>
                          </>
                        )}

                        {step === 'start' && (
                          <>
                            <ol className="m-0 grid list-none gap-5 p-0">
                              {HOW_IT_WORKS.map((part) => (
                                <li key={part.title}>
                                  <p className="m-0 type-subheading text-foreground">{part.title}</p>
                                  <p className="m-0 mt-0.5 type-body text-muted-foreground">{part.text}</p>
                                </li>
                              ))}
                            </ol>
                            <Actions>
                              <Button size="lg" variant="primary" disabled={saving} className="max-w-full" onClick={() => finish(suggested.to)}>
                                <span className="truncate">{suggested.label}</span> <ArrowRight />
                              </Button>
                              <Button size="lg" variant="ghost" disabled={saving} className="max-w-full" onClick={() => finish(elsewhere.to)}>
                                <span className="truncate">{elsewhere.label}</span>
                              </Button>
                            </Actions>
                          </>
                        )}
                      </div>
                    </div>
                  ) : done ? (
                    <div className="flex min-w-0 items-baseline gap-3">
                      <button type="button" disabled={saving} onClick={() => setStep(s.id)} className="shrink-0 rounded-xs type-subheading text-muted-foreground hover:text-foreground">
                        {s.short}
                      </button>
                      <span className="truncate type-body text-subtle-foreground">{summary[s.id]}</span>
                    </div>
                  ) : (
                    <span className="type-subheading text-subtle-foreground">{s.short}</span>
                  )}
                </li>
              )
            })}
          </ol>
        </main>
      </div>
    </Toaster>
  )
}

function Lead({ children }: { children: React.ReactNode }) {
  return <p className="m-0 type-lead text-pretty text-muted-foreground">{children}</p>
}

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>
}
