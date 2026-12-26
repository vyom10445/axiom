import { FileText, FolderOpen, LayoutDashboard, Moon, Palette, Search, Sun, TextSearch, UserRound, type LucideIcon } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { APP_HOME, getStage, MODULES, STAGE_STYLES } from '@/app/modules'
import { Kbd } from '@/components/ui/kbd'
import { useTheme } from '@/hooks/useTheme'
import { cn } from '@/lib/utils'
import { type Found, findRecords } from './api'
import { CommandPaletteContext } from './command-palette-context'
import type { StageId } from '@/types/module'

type Command = {
  id: string
  label: string
  hint: string
  group: string
  icon: LucideIcon
  stage?: StageId
  keywords: string
  run: () => void
}

/** Wait this long after the last keystroke before asking the API. */
const FIND_DELAY_MS = 200
const FIND_MIN_LENGTH = 2

/**
 * The command palette (Ctrl/⌘ K): jump to any module, paper or workspace, run an action, or
 * hand the words to the search inside papers.
 *
 * Accessibility: the input is a combobox that controls a listbox; arrow keys
 * move the active option (announced via aria-activedescendant) while focus
 * stays in the input, so typing never stops. Radix Dialog handles the focus
 * trap and Escape. Restoring the focus is done here: the input takes it before Radix
 * looks at who had it.
 */
export function CommandPaletteProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setOpen] = useState(false)
  const opener = useRef<Element | null>(null)
  const open = useCallback(() => {
    opener.current = document.activeElement
    setOpen(true)
  }, [])

  // Global shortcut.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        if (isOpen) setOpen(false)
        else open()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, open])

  return (
    <CommandPaletteContext value={{ open }}>
      {children}
      <Dialog.Root open={isOpen} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim backdrop-blur-[2px] motion-safe:animate-[scrim-in_160ms_var(--ease-out)]" />
          <Dialog.Content
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              // A command may have opened a page, which then has the focus (AppLayout).
              if (document.activeElement === document.body && opener.current instanceof HTMLElement) opener.current.focus()
            }}
            className={cn(
              'fixed top-[12vh] left-1/2 z-50 w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2',
              'overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-overlay',
              'motion-safe:animate-[overlay-in_180ms_var(--ease-out)]',
            )}
          >
            <Dialog.Title className="sr-only">Command palette</Dialog.Title>
            {/* Mounted only while open, so the query resets each time. */}
            <PaletteBody close={() => setOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </CommandPaletteContext>
  )
}

function PaletteBody({ close }: { close: () => void }) {
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()
  const [query, setQuery] = useState('')
  // The option chosen with the arrows or the mouse, by id: papers arrive after the modules,
  // and a position would then point at something else. null = the first one.
  const [active, setActive] = useState<string | null>(null)
  const listId = useId()

  const commands = useMemo<Command[]>(() => {
    const go = (path: string) => () => navigate(path)
    const list: Command[] = [
      { id: 'home', label: 'Dashboard', hint: 'Overview and research map', group: 'Go to', icon: LayoutDashboard, keywords: 'home overview map', run: go(APP_HOME) },
      { id: 'profile', label: 'Profile', hint: 'Your name and research interests', group: 'Go to', icon: UserRound, keywords: 'account name interests settings', run: go('/profile') },
      ...MODULES.map((m) => ({
        id: m.id,
        label: m.name,
        hint: m.summary,
        group: 'Go to',
        icon: m.icon,
        stage: m.stage,
        keywords: `${getStage(m.stage).name} ${m.summary}`,
        run: go(m.path),
      })),
      {
        id: 'theme',
        label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        hint: 'Appearance',
        group: 'Actions',
        icon: theme === 'dark' ? Sun : Moon,
        keywords: 'theme dark light mode appearance',
        run: toggleTheme,
      },
    ]
    if (import.meta.env.DEV) {
      list.push({ id: 'design-system', label: 'Design system', hint: 'Tokens and components (development only)', group: 'Actions', icon: Palette, keywords: 'tokens components', run: go('/design-system') })
    }
    return list
  }, [navigate, theme, toggleTheme])

  const q = query.trim()
  const [found, setFound] = useState<{ q: string; records: Found | null } | null>(null)
  useEffect(() => {
    if (q.length < FIND_MIN_LENGTH) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      findRecords(q, controller.signal)
        .then((records) => setFound({ q, records }))
        .catch(() => {
          if (!controller.signal.aborted) setFound({ q, records: null })
        })
    }, FIND_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [q])
  // Only what was found for these exact words: older results may not match any more.
  const current = found?.q === q ? found : null
  const finding = q.length >= FIND_MIN_LENGTH && !current

  const results = useMemo<Command[]>(() => {
    if (!q) return commands
    const matches = commands.filter((c) => `${c.label} ${c.keywords}`.toLowerCase().includes(q.toLowerCase()))
    if (q.length < FIND_MIN_LENGTH) return matches
    return [
      ...matches,
      ...(current?.records?.papers ?? []).map((p): Command => ({ id: `paper-${p.id}`, label: p.title, hint: p.publication_year ? String(p.publication_year) : '', group: 'Papers', icon: FileText, stage: 'collect', keywords: '', run: () => navigate(`/library/${p.id}`) })),
      ...(current?.records?.workspaces ?? []).map((w): Command => ({ id: `workspace-${w.id}`, label: w.name, hint: '', group: 'Workspaces', icon: FolderOpen, stage: 'orchestrate', keywords: '', run: () => navigate(`/workspace/${w.id}`) })),
      { id: 'inside', label: `Search inside your papers for “${q}”`, hint: 'By meaning', group: 'Search', icon: TextSearch, stage: 'collect', keywords: '', run: () => navigate(`/library/search?q=${encodeURIComponent(q)}`) },
    ]
  }, [commands, q, current, navigate])

  const activeIndex = Math.max(0, results.findIndex((c) => c.id === active))

  function run(command: Command) {
    close()
    command.run()
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (results.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive(results[(activeIndex + step + results.length) % results.length].id)
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault()
      run(results[activeIndex])
    }
  }

  return (
    <div onKeyDown={onKeyDown}>
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search aria-hidden="true" className="size-4 shrink-0 text-subtle-foreground" />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results[activeIndex] ? `${listId}-${results[activeIndex].id}` : undefined}
          aria-label="Search papers, workspaces and modules"
          placeholder="Search papers, workspaces and modules"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(null)
          }}
          className="h-13 min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-subtle-foreground focus-visible:outline-none"
        />
        <Kbd>Esc</Kbd>
      </div>

      <ul id={listId} role="listbox" aria-label="Results" className="m-0 max-h-[min(26rem,60vh)] list-none overflow-y-auto p-2">
        {results.length === 0 && (
          <li role="presentation" className="px-3 py-8 text-center text-sm text-muted-foreground">
            Nothing matches "{query}". Try a module name, such as Library or Reader.
          </li>
        )}
        {results.map((c, i) => {
          const Icon = c.icon
          const startsGroup = i === 0 || results[i - 1].group !== c.group
          return (
            <li key={c.id} role="presentation">
              {startsGroup && <p className="m-0 px-3 pt-2 pb-1.5 type-meta text-subtle-foreground">{c.group}</p>}
              <div
                id={`${listId}-${c.id}`}
                role="option"
                aria-selected={i === activeIndex}
                onMouseMove={() => setActive(c.id)}
                onClick={() => run(c)}
                className="flex h-11 cursor-pointer items-center gap-3 rounded-sm px-3 transition-colors duration-100 aria-selected:bg-accent"
              >
                <span
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-sm [&_svg]:size-4',
                    c.stage ? cn(STAGE_STYLES[c.stage].tint, STAGE_STYLES[c.stage].text) : 'bg-muted text-muted-foreground',
                  )}
                >
                  <Icon aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 truncate type-subheading text-foreground">{c.label}</span>
                <span className="hidden truncate type-meta text-subtle-foreground sm:block">{c.hint}</span>
              </div>
            </li>
          )
        })}
      </ul>

      <p role="status" className={cn('m-0 px-5 pb-2 type-meta', finding || current?.records === null ? 'text-subtle-foreground' : 'sr-only')}>
        {finding ? 'Looking through your papers and workspaces' : current?.records === null ? 'Your papers and workspaces couldn’t be searched just now.' : ''}
      </p>

      <div className="flex items-center gap-4 border-t border-border bg-muted px-4 py-2 type-meta text-subtle-foreground">
        <span className="flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> to move
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Enter</Kbd> to open
        </span>
      </div>
    </div>
  )
}
