import { useState } from 'react'
import { useSession } from '@/app/session-context'
import { useToast } from '@/components/feedback/toast-context'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Field, FormError } from '@/features/auth/fields'
import { updateProfile } from '@/features/profile/api'
import { addInterests } from '@/features/profile/interests'
import { ExperienceField, InterestsField } from '@/features/profile/ProfileFields'
import { useAiUsage } from '@/hooks/useAiUsage'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { ApiError } from '@/lib/api-client'
import { timeOfDay } from '@/lib/format'

/** What's left of today's AI requests, and what spends them. */
function AiRequests() {
  const usage = useAiUsage()
  return (
    <section aria-labelledby="ai-requests" className="mt-12 grid max-w-[36rem] gap-1.5 border-t border-border pt-8">
      <h2 id="ai-requests" className="m-0 type-heading text-foreground">
        AI requests
      </h2>
      {usage && (
        <p className="m-0 type-body text-foreground">
          You have {usage.remaining} of {usage.limit} left today. The count starts again at {timeOfDay(usage.resets_at)}.
        </p>
      )}
      <p className="m-0 type-body text-muted-foreground">
        Questions about a paper, analyses, comparisons, gap searches and syntheses use them. Reading, searching, Visual Lab and Experiment Lab don’t. A request the AI
        service fails to answer isn’t counted.
      </p>
    </section>
  )
}

/** /profile: change what onboarding asked. */
export function ProfilePage() {
  useDocumentTitle('Profile')
  const { user, updateUser } = useSession()
  const toast = useToast()
  const [name, setName] = useState(user.display_name)
  const [interests, setInterests] = useState(user.research_interests)
  const [draft, setDraft] = useState('')
  const [experience, setExperience] = useState(user.experience)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    const all = addInterests(interests, draft)
    setSaving(true)
    setError(null)
    try {
      const saved = await updateProfile({ display_name: name, research_interests: all, experience })
      updateUser(saved)
      setName(saved.display_name)
      setInterests(saved.research_interests)
      setDraft('')
      toast({ title: 'Profile saved', tone: 'success' })
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : new ApiError(String(failure), 0))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DocumentLayout>
      <PageHeader title="Profile" description={`Signed in as ${user.email}. Only you can see this page.`} />
      <form onSubmit={submit} className="grid max-w-[36rem] grid-cols-1 gap-8">
        {error && <FormError>{error.message}</FormError>}
        <Field label="Name" name="name" autoComplete="name" maxLength={120} value={name} onValueChange={setName} error={name.trim() ? undefined : 'Enter a name.'} />
        <InterestsField value={interests} onChange={setInterests} draft={draft} onDraftChange={setDraft} />
        <ExperienceField value={experience} onChange={setExperience} />
        <Button type="submit" variant="primary" size="lg" loading={saving} className="justify-self-start">
          Save profile
        </Button>
      </form>
      <AiRequests />
    </DocumentLayout>
  )
}
