# Axiom: Design System

> Established in Session 1.5. Tokens live in `frontend/src/index.css`, primitives in `frontend/src/components/`. A live reference of every token and component state is at **`/design-system`** (development builds only).

## 1. Direction: "Lab notebook"

Axiom is where researchers read, mark up, compare and test. Its look comes from the research notebook rather than from software templates: **blue-black ink on cool notebook paper**, a **ballpoint blue** for actions, and one signature, the **highlighter**.

- **Paper, not cream.** The canvas is a cool grey-green notebook paper (#F2F3EE). It keeps the calm, light feel of the first placeholder, while staying clear of the warm-cream-plus-serif look that most AI products (including Claude) use.
- **The highlighter is the one bold thing.** It marks *where you are* (the current nav item and the page title) and *what you've marked* (selected text, highlighted passages). Nothing decorative uses it.
- **Ballpoint for action.** Primary buttons, links and keyboard focus are ballpoint blue. Text is ink; secondary text is graphite and pencil.
- **Color means something.** Moss, ochre and red-pen appear only for success, warning and danger. Data colors (charts, graph clusters) are a separate palette, designed with Visual Lab.
- **One typeface, chosen for reading data.** Atkinson Hyperlegible (below).

Revised in Session 1.5 after review: the first direction ("Cyanotype", dark Prussian blue with Newsreader + Instrument Sans) was rejected as too dark, and its fonts read as Claude's own interface.

## 2. Tokens

Two layers in `index.css`:

1. **Raw palette** (`:root`): the only place hex values appear (`--paper`, `--ballpoint`, `--highlighter`, ...).
2. **Semantic tokens** (`:root`), named after shadcn/ui's conventions (`--background`, `--primary`, `--muted-foreground`, ...), plus `--highlight`. Components only use these, via Tailwind utilities (`bg-card`, `text-muted-foreground`, `bg-highlight`).

`@theme inline` maps the semantic tokens to Tailwind utilities and **removes Tailwind's default palette and scales**, so `bg-purple-500` or `rounded-xl` don't exist: off-system values fail to style rather than drift in.

### Color

| Name | Token | Hex | Role | Contrast (paper / sheet / tray) |
|---|---|---|---|---|
| Paper | `background` | #F2F3EE | App canvas | — |
| Sheet | `card`, `popover` | #FBFBF8 | Panels, cards, inputs | — |
| Tray | `accent`, `secondary`, `muted` | #E8EAE2 | Hover, secondary buttons | — |
| Tray pressed | `pressed` | #DDE0D6 | Active (pressed) state | — |
| Rule | `border` | #D4D7CC | Dividers (decorative) | — |
| Rule strong | `input` | #7B8175 | Control boundaries | 3.6 / 3.9 / 3.3 (≥ 3:1) |
| Ink | `foreground` | #1B2130 | Primary text | 14.4 / 15.5 / 13.2 |
| Graphite | `muted-foreground` | #4F5663 | Secondary text | 6.6 / 7.1 / 6.1 |
| Pencil | `subtle-foreground` | #5E6571 | Tertiary text, placeholders | 5.3 / 5.7 / 4.8 |
| Ballpoint | `primary`, `ring` | #2541B2 | Actions, links, focus | 7.6 / 8.2 / 7.0; white on it 8.5 |
| Highlighter | `highlight` | #F5E15A | Current location, selection, marks | ink on it 12.1 |
| Moss | `success` | #2D6A4F | Success | 5.7 / 6.2 / 5.3 |
| Ochre | `warning` | #8A5800 | Warning | 5.4 / 5.8 / 5.0 |
| Red pen | `destructive` | #B42318 | Danger | 5.9 / 6.3 / 5.4 |

Every text token meets WCAG AA (4.5:1) on every surface; control boundaries meet 3:1. The Reader shows papers on `sheet`.

### Typography

**Atkinson Hyperlegible Next** for everything, **Atkinson Hyperlegible Mono** for code, parameters and identifiers (not for labels). The family was designed by the Braille Institute so that easily confused characters stay distinct (`I l 1`, `O 0`, `rn m`). In a research tool that matters: DOIs, arXiv IDs, hyperparameters and citations must be read exactly. One superfamily keeps the voice consistent; hierarchy comes from size and weight.

Self-hosted through `@fontsource-variable/*` (no third-party font requests). Scale (px): 12, 14 (interface default), 16, 18 (reading, line-height 1.55), 21, 24, 36, 48. Page titles: regular weight, slight negative tracking, with the highlighter stroke (`.highlighted`). No all-caps labels. Use `.tabular` for numbers in columns.

### Space, radius, elevation, motion

- **Spacing:** Tailwind's 4px grid (`gap-2`, `px-3`, ...). Controls are 28px (`sm`), 32px (`md`, default) and 40px (`lg`) tall.
- **Widths:** `max-w-reading` (42rem, about 70 characters) for prose; `max-w-page` (64rem) for wider document pages.
- **Radius:** `rounded-sm` (4px) for controls, `rounded-md` (6px) for panels and cards, `rounded-full` for dots. That's all.
- **Elevation:** none for flat UI; surfaces separate by lightness and 1px lines. `shadow-overlay` is reserved for floating layers (menus, popovers, canvas tool palettes).
- **Motion:** 120ms ease-out color transitions on interactive elements. Nothing moves on its own. `prefers-reduced-motion` disables transitions and the loading spinner's rotation.

## 3. States

| State | Treatment |
|---|---|
| Hover | One surface step lighter (`hover:bg-accent`); primary button goes to `primary-hover` |
| Active | `active:bg-pressed` (primary: `primary-pressed`) |
| Focus | Global `:focus-visible` rule: 2px ballpoint outline, 2px offset (inputs: 0 offset + ballpoint border). Shown for keyboard, not mouse clicks |
| Current location | Nav item filled with the highlighter, driven by `aria-current="page"`; the page title carries the highlighter stroke |
| Disabled | 50% opacity, `not-allowed` cursor, no hover change (`enabled:` variants) |
| Loading | `Button loading`: spinner replaces the icon, `aria-busy`, disabled |
| Invalid | `aria-invalid="true"` on an input: red border and focus outline; pair with an error message linked by `aria-describedby` |

## 4. Icons

**Lucide** (`lucide-react`) only. Stroke width 1.75 everywhere (global rule in `index.css`). 16px in normal controls, 14px in small ones and badges, sized by the parent component (`[&_svg]:size-4`) so call sites just write `<Search />`. Decorative icons get `aria-hidden`; icon-only buttons need an `aria-label`. Each module's icon is defined in `src/app/modules.ts`.

## 5. Components

`src/components/ui/` holds primitives whose source came from **shadcn/ui** and was restyled for Axiom. We own this code: edit it directly.

| Component | Variants / parts | Use |
|---|---|---|
| `Button` | `primary` (one per region), `secondary` (default), `outline`, `ghost`, `destructive`, `link`; sizes `sm`, `md`, `lg`, `icon`, `icon-sm`; `loading`; `asChild` (render a router `<Link>` as a button) | Actions |
| `Input` | text, file; `aria-invalid` | Single-line entry |
| `Label` | — | Labels for controls (`htmlFor`) |
| `Badge` | `neutral` (default), `primary`, `success`, `warning`, `danger` | Status or category, not decoration |
| `Card` | `CardHeader`, `CardTitle`, `CardDescription`, `CardAction`, `CardContent`, `CardFooter` | A self-contained object (a run, a paper). Not a wrapper for every section |

Others: `components/navigation/NavItem` + `SideNav` (primary navigation), `components/PageHeader` (serif title + description + actions).

Adding another shadcn component: `pnpm dlx shadcn@4.24.1 add <name>` (uses `components.json`), then restyle it to the tokens: remove `dark:` variants, `rounded-lg`/`xl`, `ring-*` focus styles (the global focus rule handles focus), and check it on `/design-system`.

## 6. Layout archetypes

The ten modules do different kinds of work, so they don't share one page template. `AppLayout` provides only the navigation frame; each page picks one archetype. The archetype per module is recorded in `modules.ts` (`layout`).

```
Document                Reader                   Canvas                    Console
┌──┬────────────┐       ┌──┬────────┬─────┐      ┌──┬────────────────┐      ┌──┬──────┬────────┐
│  │ Title      │       │  │        │Notes│      │  │ ┌tools┐   ┌insp┐│      │  │ runs │ chart  │
│  │ ─────────  │       │  │ paper  │ Q&A │      │  │ └─────┘   │    ││      │  │      ├────────┤
│  │ prose/list │       │  │ (light │ cite│      │  │   full-bleed   ││      │  │      │ logs   │
│  │  ≤ 42rem   │       │  │ paper) │     │      │  │   graph / plot └┘│      │  │      │ (mono) │
└──┴────────────┘       └──┴────────┴─────┘      └──┴────────────────┘      └──┴──────┴────────┘
```

| Archetype | Modules | Shape |
|---|---|---|
| **Document** | Discovery, Library, Research Intelligence, Gap Intelligence, Workspace | Padded, left-aligned, width-limited column (`DocumentLayout`; `wide` for tables) |
| **Reader** | Intelligent Reader | Split: the paper on a `sheet` surface beside a side panel for notes, questions and citations; highlights use the highlighter. Resizable; side panel collapses below `lg` |
| **Canvas** | Research Graph, Visual Lab | Full-bleed, no page padding or max width. Tools and inspector float on `popover` with `shadow-overlay` |
| **Console** | Experiment Lab, AI Research Agents | Dense, resizable panes: run list, metrics, logs (monospace), compact 28px controls |

Only `DocumentLayout` exists today; the other three are built with the modules that need them (and their dependencies, e.g. a PDF renderer or graph library, are chosen then).

## 7. Writing

Sentence case. Plain verbs that say what happens ("Start run", not "Submit"). Errors say what happened and what to do. No middle-dot meta strings, no ALL-CAPS eyebrows, no decorative numbering.
