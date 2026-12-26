import { useEffect, useState } from 'react'

/**
 * Tells screen readers which page opened. A browser does this by itself when it loads a page;
 * here the router swaps the content without loading one, so nothing would be said. It speaks
 * the tab title each time it changes (useDocumentTitle), not the first one, which is read anyway.
 */
export function PageAnnouncer() {
  const [title, setTitle] = useState('')
  useEffect(() => {
    const observer = new MutationObserver(() => setTitle(document.title.replace(/ · Axiom$/, '')))
    observer.observe(document.head, { subtree: true, childList: true, characterData: true })
    return () => observer.disconnect()
  }, [])
  return (
    <p aria-live="polite" data-page-announcer className="sr-only">
      {title}
    </p>
  )
}
