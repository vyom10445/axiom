import { MessageSquareQuote } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { STAGE_STYLES } from '@/app/modules'
import { AiUsageNote } from '@/components/AiUsageNote'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { AnswerSource } from './api'
import { AnswerView } from './AnswerView'
import type { QuestionEntry } from './useQuestions'

const MAX_QUESTION = 1000

// Questions most papers can answer. Choosing one fills the box; asking stays your
// decision, because each question spends one of your AI requests.
const STARTERS = ['What problem does this paper address?', 'What method does it propose?', 'What are the main results?', 'What limitations does it mention?']

type AskPanelProps = {
  entries: QuestionEntry[]
  pending: boolean
  onAsk: (question: string) => void
  onRetry: (id: number) => void
  onOpenSource: (source: AnswerSource) => void
}

/** The panel's Ask view: a question box, then the answers, newest first. */
export function AskPanel({ entries, pending, onAsk, onRetry, onOpenSource }: AskPanelProps) {
  const [draft, setDraft] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const hintId = useId()
  const question = draft.trim()
  const valid = question.length >= 3 && question.length <= MAX_QUESTION

  function submit(event?: React.FormEvent) {
    event?.preventDefault()
    if (!valid || pending) return
    onAsk(question)
    setDraft('')
  }

  return (
    <div className="grid gap-5 p-5">
      <form onSubmit={submit} className="grid gap-2">
        <label htmlFor="reader-question" className="type-subheading text-foreground">
          Ask about this paper
        </label>
        <Textarea
          id="reader-question"
          ref={input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter asks; Shift+Enter adds a line, as in most chat boxes.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e)
          }}
          maxLength={MAX_QUESTION}
          placeholder="For example: how is the model evaluated?"
          aria-describedby={hintId}
          className="min-h-16"
        />
        <div className="flex items-start justify-between gap-3">
          <p id={hintId} className="m-0 type-meta text-subtle-foreground">
            Answers use only this paper's text. <AiUsageNote busy={pending} />
          </p>
          <Button type="submit" variant="primary" size="sm" disabled={!valid} loading={pending}>
            Ask
          </Button>
        </div>
        {question.length > MAX_QUESTION - 100 && (
          <p className="m-0 type-meta text-subtle-foreground" aria-live="polite">
            {question.length} of {MAX_QUESTION} characters
          </p>
        )}
      </form>

      {entries.length === 0 ? (
        <EmptyState
          size="sm"
          icon={MessageSquareQuote}
          tone={STAGE_STYLES.understand.text}
          title="Answers cite the paper"
          description="Each statement links to the passage it comes from. Select a citation to open its page."
          actions={
            <div className="grid gap-1">
              {STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => {
                    setDraft(starter)
                    input.current?.focus()
                  }}
                  className="cursor-pointer justify-self-start rounded-xs text-left type-body text-primary hover:underline"
                >
                  {starter}
                </button>
              ))}
            </div>
          }
        />
      ) : (
        <ol role="list" aria-label="Questions and answers" className="m-0 grid list-none gap-6 p-0">
          {entries.toReversed().map((entry) => (
            <li key={entry.id} className="grid gap-3 border-t border-border pt-5 first:border-t-0 first:pt-0">
              <h3 className="m-0 type-subheading break-words text-foreground">{entry.question}</h3>
              {entry.status === 'pending' && <Answering />}
              {entry.status === 'failed' && (
                <ErrorNotice size="sm" title="Couldn't answer this question" error={entry.error} onRetry={pending ? undefined : () => onRetry(entry.id)} />
              )}
              {entry.status === 'answered' && <AnswerView answer={entry.answer} onOpenSource={onOpenSource} />}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function Answering() {
  return (
    <div className="grid gap-2">
      <p role="status" className="m-0 type-meta text-subtle-foreground">
        Finding the relevant passages and writing an answer…
      </p>
      <span aria-hidden="true" className="skeleton h-3 w-full" />
      <span aria-hidden="true" className="skeleton h-3 w-11/12" />
      <span aria-hidden="true" className="skeleton h-3 w-3/5" />
    </div>
  )
}
