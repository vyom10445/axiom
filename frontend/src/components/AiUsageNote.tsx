import { useAiUsage } from '@/hooks/useAiUsage'
import { timeOfDay } from '@/lib/format'

type AiUsageNoteProps = {
  /** The most requests the action can take. */
  requests?: number
  /** It may take fewer (a workflow reuses current results) and stops partway if they run out. */
  upTo?: boolean
  /** The action is running: the count is read again when it ends. */
  busy?: boolean
}

/** What an AI action sends and costs, and what's left today, as text to put beside its button. */
export function AiUsageNote({ requests = 1, upTo = false, busy = false }: AiUsageNoteProps) {
  const usage = useAiUsage(busy)
  const cost = upTo ? `Uses up to ${requests} AI requests, fewer if current results are reused` : `Uses ${requests} AI request${requests === 1 ? '' : 's'}`
  const sends = 'Sends text from your papers to Google’s Gemini.'
  if (!usage) return <>{sends} {cost}.</>
  const renewed = timeOfDay(usage.resets_at)
  if (usage.remaining === 0) {
    return (
      <span className="text-warning">
        You’ve used today’s {usage.limit} AI requests. You get {usage.limit} more at {renewed}.
      </span>
    )
  }
  return (
    <>
      {sends} {cost}. You have {usage.remaining} of {usage.limit} left today.
      {upTo && usage.remaining < requests && ` If they run out, it stops where it is and you can resume it after ${renewed}.`}
    </>
  )
}
