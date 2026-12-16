import { useEffect } from 'react'

/** Sets the browser tab title, e.g. "Research Library · Axiom". */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · Axiom`
  }, [title])
}
