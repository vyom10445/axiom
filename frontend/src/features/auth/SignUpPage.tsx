import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { safeNext, SIGN_IN, withNext } from '@/app/session-path'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api-client'
import { forgetInviteCode, inviteCode } from '@/lib/invite'
import { getSignUpOptions, signUp } from './api'
import { AuthLayout } from './AuthLayout'
import { Field, FormError, WakingNote } from './fields'

const MIN_PASSWORD = 12 // the API's own rule (backend/app/schemas/auth.py), which has the last word

type Values = { name: string; email: string; password: string; invite: string }

function problems({ name, email, password, invite }: Values, inviteRequired: boolean): Partial<Values> {
  return {
    invite: inviteRequired && !invite.trim() ? 'Enter the invite code you were given.' : undefined,
    name: name.trim() ? undefined : 'Enter your name.',
    email: /^\S+@\S+\.\S+$/.test(email.trim()) ? undefined : 'Enter an email address like name@example.org.',
    password: password.length >= MIN_PASSWORD ? undefined : `Use at least ${MIN_PASSWORD} characters. You have ${password.length}.`,
  }
}

export function SignUpPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const form = useRef<HTMLFormElement>(null)
  const [values, setValues] = useState<Values>(() => ({ name: '', email: '', password: '', invite: inviteCode(params.get('invite')) }))
  const [submitted, setSubmitted] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  /** The address the API said is taken: the message goes away when it's changed. */
  const [taken, setTaken] = useState<string | null>(null)

  // Someone with a code sees it at once: the API may need a minute to wake up and answer.
  const [inviteRequired, setInviteRequired] = useState(values.invite !== '')
  /** The code the API refused: the message goes away when it's changed. */
  const [refused, setRefused] = useState<{ code: string; message: string } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    getSignUpOptions(controller.signal)
      .then((options) => setInviteRequired(options.invite_required))
      .catch(() => {}) // the API asks for the code when the form is sent, too
    return () => controller.abort()
  }, [])

  const found = submitted ? problems(values, inviteRequired) : {}
  const set = (key: keyof Values) => (value: string) => setValues((v) => ({ ...v, [key]: value }))
  const focus = (name: string) => form.current?.querySelector<HTMLInputElement>(`[name=${name}]`)?.focus()

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitted(true)
    const wrong = problems(values, inviteRequired)
    const first = (['invite', 'name', 'email', 'password'] as const).find((key) => wrong[key])
    if (first) return focus(first)
    setSending(true)
    setError(null)
    try {
      await signUp({ email: values.email, display_name: values.name, password: values.password, invite_code: values.invite })
      forgetInviteCode()
      await navigate(next, { replace: true })
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setTaken(values.email)
        focus('email')
      } else if (failure instanceof ApiError && failure.code === 'invalid_invite') {
        setInviteRequired(true)
        setRefused({ code: values.invite, message: failure.message })
        setTimeout(() => focus('invite')) // the field may only be appearing now
      } else setError(failure instanceof ApiError ? failure : new ApiError(String(failure), 0))
    } finally {
      setSending(false)
    }
  }

  return (
    <AuthLayout
      title="Create an account"
      footer={
        <>
          Have an account? <Link className="text-primary underline underline-offset-2" to={withNext(SIGN_IN, next)}>Sign in</Link>
        </>
      }
    >
      <form ref={form} noValidate onSubmit={submit} className="grid gap-5">
        {error && <FormError>{error.isNetworkError ? `${error.message}. Check your connection, then try again.` : error.message}</FormError>}
        {inviteRequired && (
          <Field
            label="Invite code"
            name="invite"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={200}
            value={values.invite}
            onValueChange={set('invite')}
            hint="Axiom is open to invited people for now. The code comes from whoever invited you."
            error={found.invite ?? (refused?.code === values.invite ? refused.message : undefined)}
          />
        )}
        <Field label="Name" name="name" autoComplete="name" maxLength={120} value={values.name} onValueChange={set('name')} error={found.name} />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          maxLength={320}
          value={values.email}
          onValueChange={set('email')}
          error={
            found.email ??
            (taken !== null && taken === values.email ? (
              <>
                This email already has an account. <Link className="text-primary underline underline-offset-2" to={withNext(SIGN_IN, next)}>Sign in instead</Link>
              </>
            ) : undefined)
          }
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          maxLength={128}
          value={values.password}
          onValueChange={set('password')}
          hint="At least 12 characters; a short sentence works. Axiom can't reset a forgotten password by email yet, so keep it somewhere safe."
          error={found.password}
        />
        <Button type="submit" variant="primary" size="lg" loading={sending}>
          Create account
        </Button>
        <WakingNote sending={sending} />
        <p className="m-0 type-meta text-muted-foreground">
          Axiom’s AI features send text from your papers to Google’s Gemini, and Google may use it to improve its products. Don’t upload confidential papers.
        </p>
      </form>
    </AuthLayout>
  )
}
