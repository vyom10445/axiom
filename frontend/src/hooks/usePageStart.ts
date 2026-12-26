import { type RefObject, useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

/**
 * Starts each new page at its top, for a frame whose inner area scrolls instead of the window
 * (the router's scroll restoration doesn't reach it), and moves the keyboard there.
 */
export function usePageStart(scrollRef: RefObject<HTMLElement | null>, mainRef: RefObject<HTMLElement | null>): void {
  const { pathname } = useLocation()
  const shownPath = useRef(pathname)
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
    if (shownPath.current === pathname) return // the first page: the browser handles focus
    shownPath.current = pathname
    // The link that was followed may be gone or far away. Start the keyboard at the new page,
    // unless the page has already put the focus somewhere in itself.
    if (!mainRef.current?.contains(document.activeElement)) mainRef.current?.focus({ preventScroll: true })
  }, [pathname, scrollRef, mainRef])
}
