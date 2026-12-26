import { useContext } from 'react'
import { SessionContext } from '@/app/session-context'
import { AppLayout } from './AppLayout'
import { VisitorLayout } from './VisitorLayout'

/** The app shell for someone signed in. Without a session only public pages get this far (SessionGate). */
export function PageFrame() {
  return useContext(SessionContext) ? <AppLayout /> : <VisitorLayout />
}
