import { Lock, Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip } from '@/components/ui/tooltip'
import type { Parameter } from './types'
import { formatParameterValue, parameterKind, parseParameterLines, parseParameterValue } from './records'

type Row = { name: string; text: string }

const KIND_LABEL = { number: 'number', boolean: 'true or false', text: 'text' } as const

/**
 * A run's configuration: named values, in the order written. Each value keeps its type
 * (`4000` is a number, `"4000"` text, `true` a boolean), shown beside it. A finished run's
 * configuration is read-only: changing it means a new run.
 */
export function ParameterEditor({ parameters, locked, onSave }: { parameters: Parameter[]; locked: boolean; onSave: (parameters: Parameter[]) => Promise<boolean> }) {
  if (locked) return <ParameterTable parameters={parameters} />
  return <Editor parameters={parameters} onSave={onSave} />
}

function ParameterTable({ parameters }: { parameters: Parameter[] }) {
  if (parameters.length === 0) return <p className="m-0 type-body text-muted-foreground">No parameters were recorded for this run.</p>
  return (
    <div className="grid gap-2">
      <table className="w-full border-collapse type-body">
        <caption className="sr-only">Parameters</caption>
        <tbody>
          {parameters.map((p) => (
            <tr key={p.name} className="border-b border-border last:border-0">
              <th scope="row" className="py-1.5 pr-4 text-left font-mono text-sm font-normal text-muted-foreground">
                {p.name}
              </th>
              <td className="py-1.5 font-mono text-sm text-foreground tabular-nums">{formatParameterValue(p.value)}</td>
              <td className="py-1.5 pl-3 text-right type-meta text-subtle-foreground">{KIND_LABEL[parameterKind(p.value)]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 flex items-center gap-1.5 type-meta text-subtle-foreground">
        <Lock aria-hidden="true" className="size-3.5" /> Kept as recorded, because the run is finished.
      </p>
    </div>
  )
}

function Editor({ parameters, onSave }: { parameters: Parameter[]; onSave: (parameters: Parameter[]) => Promise<boolean> }) {
  const id = useId()
  const initial = parameters.map((p) => ({ name: p.name, text: formatParameterValue(p.value) }))
  const [rows, setRows] = useState<Row[]>(initial)
  const [paste, setPaste] = useState('')
  const [pasteErrors, setPasteErrors] = useState<number[]>([])
  const [saving, setSaving] = useState(false)

  const filled = rows.filter((r) => r.name.trim() || r.text.trim())
  const names = filled.map((r) => r.name.trim())
  const duplicate = names.find((n, i) => n && names.indexOf(n) !== i)
  const unnamed = filled.some((r) => !r.name.trim())
  const next = filled.map((r) => ({ name: r.name.trim(), value: parseParameterValue(r.text) }))
  const changed = JSON.stringify(next) !== JSON.stringify(parameters)
  const problem = duplicate ? `“${duplicate}” is given twice.` : unnamed ? 'Every value needs a name.' : null

  const setRow = (index: number, row: Partial<Row>) => setRows((all) => all.map((r, i) => (i === index ? { ...r, ...row } : r)))

  function addPasted() {
    const { parameters: pasted, errors } = parseParameterLines(paste)
    setPasteErrors(errors.map((e) => e.line))
    if (pasted.length === 0) return
    setRows((all) => {
      const kept = all.filter((r) => (r.name.trim() || r.text.trim()) && !pasted.some((p) => p.name === r.name.trim()))
      return [...kept, ...pasted.map((p) => ({ name: p.name, text: formatParameterValue(p.value) }))]
    })
    if (errors.length === 0) setPaste('')
  }

  return (
    <div className="grid gap-3">
      {rows.length > 0 && (
        <ul role="list" className="m-0 grid list-none gap-1.5 p-0">
          {rows.map((row, index) => {
            const kind = row.text.trim() ? KIND_LABEL[parameterKind(parseParameterValue(row.text))] : ''
            return (
              <li key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6.5rem_auto]">
                <Input aria-label={`Parameter ${index + 1} name`} value={row.name} maxLength={100} placeholder="name" className="h-7 font-mono" onChange={(e) => setRow(index, { name: e.target.value })} />
                <Input aria-label={`Parameter ${index + 1} value`} value={row.text} maxLength={500} placeholder="value" className="h-7 font-mono" onChange={(e) => setRow(index, { text: e.target.value })} />
                <span className="hidden type-meta text-subtle-foreground sm:block" aria-live="polite">
                  {kind}
                </span>
                <Tooltip label="Remove this parameter">
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove parameter ${index + 1}`} onClick={() => setRows((all) => all.filter((_, i) => i !== index))}>
                    <X />
                  </Button>
                </Tooltip>
              </li>
            )
          })}
        </ul>
      )}
      {rows.length === 0 && <p className="m-0 type-body text-muted-foreground">No parameters yet. Add them one by one, or paste a configuration.</p>}
      <p className="m-0 type-meta text-subtle-foreground">Numbers and true or false keep their type. To keep a number as text, put it in quotes: "3".</p>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => setRows((all) => [...all, { name: '', text: '' }])}>
          <Plus /> Add a parameter
        </Button>
      </div>

      <details className="group">
        <summary className="cursor-pointer rounded-xs type-meta text-primary hover:underline">Paste a configuration</summary>
        <div className="mt-2 grid gap-2">
          <label htmlFor={`${id}-paste`} className="type-meta text-muted-foreground">
            One per line: <code className="font-mono">lr = 0.001</code>, <code className="font-mono">lr: 0.001</code> or <code className="font-mono">--lr 0.001</code>. Names already
            listed are replaced.
          </label>
          <Textarea id={`${id}-paste`} rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} className="font-mono text-sm" spellCheck={false} />
          {pasteErrors.length > 0 && (
            <p className="m-0 type-meta text-warning">
              Couldn’t read line{pasteErrors.length === 1 ? '' : 's'} {pasteErrors.join(', ')}: left in the box.
            </p>
          )}
          <div>
            <Button size="sm" onClick={addPasted} disabled={!paste.trim()}>
              Add these
            </Button>
          </div>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
        <Button
          variant="primary"
          size="sm"
          loading={saving}
          disabled={!changed || !!problem}
          onClick={async () => {
            setSaving(true)
            const saved = await onSave(next)
            setSaving(false)
            if (saved) setRows(next.map((p) => ({ name: p.name, text: formatParameterValue(p.value) })))
          }}
        >
          Save configuration
        </Button>
        {problem && <p className="m-0 type-meta text-warning">{problem}</p>}
        {!problem && changed && <p className="m-0 type-meta text-subtle-foreground">Unsaved changes</p>}
      </div>
    </div>
  )
}
