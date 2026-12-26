import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { safeNext } from '@/app/session-path'
import { Wordmark } from '@/components/brand/AxiomMark'
import { ATTENTION } from '@/components/brand/claims'
import { TracedClaim } from '@/components/brand/TracedClaim'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { getMe } from './api'

/**
 * The frame of the sign-in and sign-up pages (DESIGN_SYSTEM §1b): the form on the sheet, one
 * traced claim on the chassis beside it. Below 1024px only the form.
 * Someone who is already signed in goes straight to where they were heading.
 */
export function AuthLayout({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) {
  useDocumentTitle(title)
  const next = safeNext(useSearchParams()[0].get('next'))
  const [signedIn, setSignedIn] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    getMe(controller.signal)
      .then(() => setSignedIn(true))
      .catch(() => {}) // signed out, or the API is unreachable: either way, show the form
    return () => controller.abort()
  }, [])
  if (signedIn) return <Navigate replace to={next} />

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[30rem_1fr] lg:p-2">
      <main className="flex flex-col bg-sheet-lit px-6 py-8 shadow-sheet sm:px-12 sm:py-10 lg:rounded-lg">
        <Link to="/" aria-label="Axiom, home" className="w-fit rounded-sm no-underline">
          <Wordmark className="text-xl" />
        </Link>
        <div className="mx-auto my-auto w-full max-w-[24rem] py-12">
          <h1 className="m-0 mb-7 type-title text-foreground">{title}</h1>
          {children}
          <p className="m-0 mt-7 type-body text-muted-foreground">{footer}</p>
        </div>
      </main>
      <aside aria-label="What Axiom does" className="hidden self-center justify-self-center px-14 lg:block">
        <div className="max-w-[40rem]">
          <p className="m-0 mb-8 type-lead text-muted-foreground">Axiom shows where its answers come from. For example:</p>
          <TracedClaim {...ATTENTION} />
        </div>
      </aside>
    </div>
  )
}
