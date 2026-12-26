import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { safeNext, SIGN_UP, withNext } from '@/app/session-path'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api-client'
import { signIn } from './api'
import { AuthLayout } from './AuthLayout'
import { Field, FormError, WakingNote } from './fields'

export function SignInPage() {
  const navigate = useNavigate()
  const next = safeNext(useSearchParams()[0].get('next'))
  const ended = (useLocation().state as { ended?: boolean } | null)?.ended === true
  const form = useRef<HTMLFormElement>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  const missing = { email: !email.trim(), password: !password }
  const focus = (name: string) => form.current?.querySelector<HTMLInputElement>(`[name=${name}]`)?.focus()

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitted(true)
    if (missing.email || missing.password) return focus(missing.email ? 'email' : 'password')
    setSending(true)
    setError(null)
    try {
      await signIn({ email, password })
      await navigate(next, { replace: true })
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : new ApiError(String(failure), 0))
      focus('password')
    } finally {
      setSending(false)
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      footer={
        <>
          New to Axiom? <Link className="text-primary underline underline-offset-2" to={withNext(SIGN_UP, next)}>Create an account</Link>
        </>
      }
    >
      <form ref={form} noValidate onSubmit={submit} className="grid gap-5">
        {ended && !error && <p role="status" className="m-0 type-body text-muted-foreground">Your session ended. Sign in to go back to where you were.</p>}
        {error && (
          <FormError>
            <p className="m-0">{error.isNetworkError ? `${error.message}. Check your connection, then try again.` : error.message}</p>
            {error.code === 'invalid_credentials' && (
              <p className="m-0 mt-1 text-muted-foreground">Axiom can't send password reset emails yet. If you forgot yours, whoever runs this copy of Axiom can set a new one.</p>
            )}
          </FormError>
        )}
        <Field label="Email" name="email" type="email" autoComplete="username" maxLength={320} value={email} onValueChange={setEmail} error={submitted && missing.email ? 'Enter your email.' : undefined} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" maxLength={128} value={password} onValueChange={setPassword} error={submitted && missing.password ? 'Enter your password.' : undefined} />
        <Button type="submit" variant="primary" size="lg" loading={sending}>
          Sign in
        </Button>
        <WakingNote sending={sending} />
      </form>
    </AuthLayout>
  )
}
