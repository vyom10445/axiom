# Axiom: Design System

> Established in Session 1.5 ("Instrument"), refined in Session 1.6: dark-first, type roles, surface depth, the re-routed research map and the interaction layer. Session 5.2 added the brand (§1b): a new mark, a new display face, a clearer signal blue and the public-page tokens. Tokens live in `frontend/src/index.css`, primitives in `frontend/src/components/`. A live reference of every token and component state is at **`/design-system`** (development builds only), and of the brand at **`/brand`**.

## 1. Direction: "Instrument"

Axiom should feel like a precision instrument a researcher keeps open all day, not a dashboard template. Three ideas carry that:

- **Planes, not lines.** The interface is built from stacked surfaces. Navigation sits on a dark **chassis**; work happens on a **sheet** inset into it; objects on the sheet (cards, inputs, the current nav item, map nodes) are **raised**; the command palette, menus, tooltips and toasts are **overlays**. Each plane is one step lighter and lit by a 1px highlight on its top edge, so depth reads without heavy shadows or blur.
- **The research map is the app's signature.** The dashboard's "How Axiom works" is the module graph drawn as an interactive instrument. **Solid links work today; dashed links are planned** (`planned` in `MODULE_FLOWS`), and only solid ones carry the travelling signal.
- **Color carries meaning.** Four **stage hues** (Collect teal, Understand indigo, Create amber, Orchestrate magenta) mark which part of the research process a module belongs to. **Signal blue** is for links, selection and focus; the main button is **gesso** (ink on ivory in light), found by its weight. The **highlighter** is for text selection and marked passages. Nothing is colored for decoration; no gradients except the sheet's barely visible top light.

**Dark ("Night lab") is the default; light ("Daylight") is opt-in.** Researchers spend hours in the product, often in the evening.

Inspirations named by the product owner: Linear (density, the command palette), Arc (the inset sheet), Readwise Reader (reading comfort), Notion (calm), Spline (a live, spatial hero). Rejected along the way: "Cyanotype" (too dark as a default and fonts read as Claude's), "Lab notebook" (too flat, no signature, dated layout).

## 1b. Brand (Session 5.2)

**One idea: every claim can be traced to its source.** The brand shows that instead of saying it. Sign-in, onboarding and the app share one design system. The landing page is the one exception, written down in §1c.

**The mark** (`components/brand/`). An "A" in two pieces: **⊢**, the logician's turnstile, and one long stroke. ⊢ means "derivable"; with nothing on its left it states an axiom.
- One color, taken from the text around it. No stage hue, signal color, gradient, outline or shadow.
- `Wordmark` scales with its font size. Smallest mark: 16px. Clear space around it: the height of the crossbar's row, about a quarter of the mark.
- On a tile (favicon, app icon): ink on chassis or the reverse. `public/favicon.svg` repeats the paths in `mark.ts`: change both.

**The trace** (`TracedClaim`) is the brand's signature: a claim, a signal-colored line, and the passage it rests on, highlighted on white paper. Verbatim quotations from real papers only, one per page. The highlighter sweeps in once, and is simply there under reduced motion.

**Color has jobs.** Ink: the logo and text. Planes: depth. Action (gesso): the one main button. Signal: a link, what is selected, or a line that leads to a source. Highlighter: evidence, never a button or a background. Stage hues belong to modules, so on a public page they appear only where a module does.

**Volume.** The same parts, quieter as the user gets closer to the work:

| Surface | Plane | Type | Trace | Stage hues | Motion |
|---|---|---|---|---|---|
| Landing page | See §1c | | | | |
| Sign in, sign up | Form on the sheet, claim on the chassis (hidden on phones) | `type-title` | Yes, beside the form | No | Only the trace's mark |
| Onboarding (`/welcome`) | Sheet | `type-display` for the current step, `type-subheading` for the others | Its line is the progress line | No (the workspace form keeps its icon) | None: the line is longer at each step |
| Application | Chassis, sheet, raised | `type-title` and below | No: real citations do this job | Wayfinding | As in §4 |

**Layout of public pages:** left-aligned, `max-w-page`, sections separated by space rather than boxes. Show the real product, not illustrations. No eyebrow labels, gradient text, glows, floating shapes, rows of identical cards, invented numbers or testimonials.

**Voice:** plain and specific. Say what Axiom does; don't call it powerful. Never promise what [LAUNCH_READINESS.md](LAUNCH_READINESS.md) lists as missing.

## 1c. The landing page's exception: the gallery

A dark room with paintings on the wall and the product running in it. These rules hold on `/` only.

- **Surfaces** (`data-surface`, `index.css`). `gallery` on `<html>`: the app's dark palette with gesso links, always dark, even for a visitor who saved the light theme. `product` on a window that shows the app: the app's own dark values. `ivory`: one light section per page.
- **Color.** Gesso (`--ink`) is the text and the main button. **Verdigris (`text-found`, `bg-found`) means "best recorded" and nothing else.** Signal blue, stage hues and the highlighter stay inside product windows.
- **Type.** EB Garamond for ideas: `type-gallery-hero` (one), `type-gallery-title`. Atkinson for everything else; Schibsted stays in the wordmark and product windows. The app's page titles use the same Garamond (§3). A heading can have two tones: the claim, then grey.
- **Paintings.** Crops, masks and tone only: never generated, repainted or inverted. Each has a plate (`type-plate`, the only capitals in Axiom), and credits are in `pages/landing/art/ART-CREDITS.md`. Never put text over a bright part. The two hands never touch. Each must say something about research where it hangs, or it goes: the gap (hero), a thinker stuck among her tools (failed runs), the gap crossed by one light (closing).
- **Motion.** `Reveal`: opacity and 16px, 700ms, once. The one loop is the live experiment, shown by the instrument and the demo together: cause on the left, effect on the right, a pause button, and it stops off screen. New rows use `lands`. Reduced motion shows the final state.
- **Content** is real or absent: recorded output, no customers, quotes or statistics that don't exist.

## 2. Tokens

Two layers in `index.css`:

1. **Raw palette**: `:root` holds the dark values, `[data-theme='light']` the light ones. The only place hex values appear.
2. **Semantic tokens**, named after shadcn/ui's conventions (`--background`, `--card`, `--primary`, ...), plus Axiom's `--sheet`, `--card-hover`, `--highlight`, `--pressed`, `--scrim` and the four `--stage-*` hues. Components only use these, via Tailwind utilities.

`@theme inline` maps semantic tokens to utilities and **removes Tailwind's default palette and scales**, so `bg-purple-500` or `rounded-xl` don't exist.

### Planes

| Plane | Utility | Dark | Light | Shadow | Holds |
|---|---|---|---|---|---|
| 0 Chassis | `bg-background` | #0B0A09 | #E9E2D4 | none | Sidebar, mobile top bar |
| Well | `bg-muted` | #100F0D | #F3EEE4 | none | Recessed: readouts, palette footer |
| 1 Sheet | `bg-sheet-lit` | #141311 | #FBF9F4 | `shadow-sheet` | The page and its toolbar. `-lit` adds a faint top light in dark |
| 2 Raised | `bg-card` | #1C1B18 | #FFFEFB | `shadow-raised` | Cards, inputs, secondary buttons, current nav item, map nodes |
| 2 Raised, hover | `bg-card-hover` | #25231F | #FFFFFF | `shadow-raised-hover` | A raised object under the pointer |
| 3 Overlay | `bg-popover` | #211F1B | #FFFEFB | `shadow-overlay` | Palette, menus, tooltips, toasts (palette over `bg-scrim`) |

Shadows in dark are a hairline ring (6–11% white), a 1px inset top highlight (4–7% white) and a black drop shadow that only deepens with the plane. **`surface-interactive`** is the utility for anything raised and clickable: it applies raised, steps to raised-hover on hover, and gives 1px on press. Hover and pressed for flat items (`bg-accent`, `bg-pressed`) are translucent ink, so they work on any plane.

### Color

Contrast is text against chassis / sheet / raised / raised-hover / overlay, checked with a WCAG script. Every text value ≥ 4.5:1; control boundaries ≥ 3:1.

| Role | Token | Dark | Light | Dark contrast (min) | Light contrast (min) |
|---|---|---|---|---|---|
| Primary text | `foreground` | #F3EEE4 | #1A1712 | 13.6 | 13.9 |
| Secondary text | `muted-foreground` | #B0A99C | #4D4638 | 6.7 | 7.3 |
| Tertiary text, placeholders | `subtle-foreground` | #958E81 | #5F5849 | 4.8 | 5.5 |
| Divider (decorative) | `border` | #2A2722 | #E2DACB | — | — |
| Control boundary | `input` | #7A7366 | #7A7263 | 3.3 | 3.7 |
| Action: the main button | `action`, `action-foreground` | #F3EEE4, text #0B0A09 | #1A1712, text #FBF9F4 | 17.1 on it | 17.0 on it |
| Signal: links, selection, focus | `primary`, `ring` | #62AAFF | #0B5CC7 | 6.5 | 4.8 |
| Text on signal | `primary-foreground` | #0B0A09 (8.2) | #FFFFFF (6.2) | | |
| Highlighter | `highlight` | #E9D65A | #F7E463 | ink on it 12.7 | 14.5 |
| Success / warning / danger | `success`, `warning`, `destructive` | #4CC38A / #E3A73B / #FF7A6E | #1A6B4A / #8A5700 / #BD241B | ≥ 6.2 | ≥ 4.7 |
| Paper: a PDF page in the Reader (Session 3.1) | `paper`, `paper-foreground` | #FFFFFF / #5F594C | same | 6.1 on paper | 6.1 |

**Warmed to match the landing page (after Session 5.5).** Both themes were a cold blue-grey; they now share the gallery's warm black and ivory, so opening the app from `/` feels like one place.

The signal was periwinkle (#8A9BFF) until Session 5.2. It sat too close to the Understand hue (ΔE 3.1 in OKLab ×100; now 7.7 dark, 8.2 light), so links and stage marks looked alike.

### Stage hues

| Stage | Utilities | Dark | Light | Modules |
|---|---|---|---|---|
| Collect | `*-stage-collect` | #3CCFBD | #08716A | Discovery, Library |
| Understand | `*-stage-understand` | #A19CFF | #4F43E0 | Reader, Intelligence, Graph |
| Create | `*-stage-create` | #E8B23A | #875900 | Gap Intelligence, Visual Lab, Experiment Lab |
| Orchestrate | `*-stage-orchestrate` | #F283C0 | #A62B70 | AI Research Agents, Workspace |

All pass 4.5:1 as text on every plane. Stages are defined in `src/app/modules.ts`. Use `STAGE_STYLES[stage]` for class names (`text`, `bg`, `tint` 12% fill, `ring`, `ringStrong`, `stroke`, `fill`). **Tailwind only generates classes it can find as literal strings**: never build one at runtime (`'bg-' + x`, `.replace(...)`); add a literal entry instead.

## 3. Typography

Four faces, self-hosted through `@fontsource-variable/*`:

- **EB Garamond**: the page's title (`type-display`, `type-title`), and the landing page's headlines. Nothing smaller: controls, data and reading text stay in Atkinson.
- **Schibsted Grotesk**: section headings and the wordmark. Drawn for news publishing: compact, with crisp terminals and a serifed `I`, so `1 I l` stay distinct at large sizes too. It replaced expanded Mona Sans in Session 5.2.
- **Atkinson Hyperlegible Next**: everything else. Designed so easily confused characters stay distinct (`I l 1`, `O 0`, `rn m`): DOIs, arXiv IDs and parameters must be read exactly.
- **Atkinson Hyperlegible Mono**: code, parameters, identifiers. Not for labels or shortcut hints.

### Type roles

Use these utilities (defined in `index.css` §4) instead of combining size, weight and family by hand. They fix family, size, weight, line height and tracking; color is applied separately.

| Role | Use | Face, weight | Size / line height |
|---|---|---|---|
| `type-hero` | The opening line of a public page, once | Schibsted 500, −0.045em | 44 → 88 (fluid) / 0.98 |
| `type-display` | Dashboard greeting, onboarding steps | EB Garamond 440, −0.02em | 46 → 64 (≥ 768px) / 1.05 |
| `type-title` | Page titles (h1) | EB Garamond 460, −0.014em | 34 → 46 / 1.1 |
| `type-heading` | Section headings (h2) | Schibsted 600, −0.018em | 18 / 24 |
| `type-subheading` | Card, group and list-item titles (h3) | Atkinson 600 | 14 / 20 |
| `type-lead` | Page descriptions | Atkinson 400 | 16 / 26 |
| `type-body` | Interface text | Atkinson 400 | 14 / 20 |
| `type-meta` | Metadata, captions, hints, stage labels | Atkinson 500, tabular figures | 12 / 16 |

Rules: weight falls as size grows (600 at 18px, 460 for titles, 440 for the display line) and tracking tightens, so the color of the text stays even. Text uses 400, meta 500, emphasis 600. Color sets the second axis of hierarchy: titles and subheadings `text-foreground`, descriptions `text-muted-foreground`, meta `text-subtle-foreground`. Reading text (the Reader) is 18/28. Sentence case; no all-caps labels.

## 4. Space, radius, motion

- **Spacing:** Tailwind's 4px grid. Controls are 28px (`sm`), 32px (`md`) and 40px (`lg`); the dashboard command field is 48px. Pages: 20px side padding on mobile, 48px from 768px.
- **Widths:** `max-w-reading` (42rem) for prose; `max-w-page` (72rem) for wide pages.
- **Public sections:** `py-section` (80 → 160px, fluid). App pages stay denser.
- **Radius grows with the plane:** `rounded-xs` 4px (badges, kbd), `rounded-sm` 6px (controls, nav items), `rounded-md` 10px (cards, panels, map nodes, menus), `rounded-lg` 14px (the sheet, the palette), `rounded-full` (dots, avatar).
- **Texture:** `bg-field` (a 20px dot grid) marks instrument surfaces only: the map and blueprints.

### Motion and interaction

| What | How | Duration / curve |
|---|---|---|
| State changes (hover, pressed, color) | `transition-*` on the changed properties only | 150ms `--ease-out` |
| Press feedback | Buttons `scale(0.97)`, nav items `0.985`, raised tiles 1px down | 150ms |
| Page change | The page fades in and rises 4px (`page-in`), keyed by path; the sheet scrolls back to the top | 220ms |
| Lazy page loading | A 2px signal-blue sweep along the top of the sheet (`useNavigation`) | while loading |
| First load of a split page | `LoadingScreen`: the mark breathing on the chassis | while loading |
| Overlays | Palette `overlay-in`; menus, tooltips `pop-in`; toasts `toast-in` with `--ease-spring` | 120–220ms |
| Theme switch | Cross-fade via the View Transitions API, where supported | browser default |
| Research map | Edges draw in once; on hover/focus/selection connections light up with a travelling signal | 800ms once; 1.1s loop while active |
| Landing showcase | The deck (`deck-lean`, `deck-window`, `page-lay`): leans 11° at the top of the page and stands up with the scroll; windows change places when chosen; those behind follow the pointer by at most 10px | 650ms; scroll-tied |

**Depth in 3D** belongs to the landing showcase only (`shadow-float` with it). The surface being used is always flat; what is behind it may turn. Animate only `transform` and `opacity`, never `filter`.

**Nothing moves on its own** except loading indicators and the one draw-in on the dashboard. `prefers-reduced-motion` turns every animation and transition off (and the theme switch becomes instant).

### Feedback

- **Toasts** (`useToast()`): the outcome of an action the user just took, named with the action's own verb. Bottom right, 4.5s, paused under the pointer, announced politely. Today they also say honestly when an action belongs to a module that isn't built yet.
- **Tooltips** (`Tooltip`): icon-only buttons and shortcut teaching. They appear on hover and keyboard focus. Never the only place for essential information.
- **Empty states** (`EmptyState`): what will be here, why it's empty and how to fill it. A dashed outline marks a slot waiting for content; an optional faint preview sketches its shape (list, timeline or tiles) and carries no data. **No fake data:** sample content must be labelled as such, and Session 1.6 uses none.

## 5. States

| State | Treatment |
|---|---|
| Hover | Raised objects step to raised-hover (`surface-interactive`); flat items `bg-accent`; primary `primary-hover` |
| Active (pressed) | Slight scale-down; `bg-pressed`; primary `primary-pressed` |
| Focus | Global `:focus-visible`: 2px signal outline, 2px offset (map nodes 3px; inputs 0 + signal border). Keyboard only |
| Links | Inside a sentence: always underlined (colour alone doesn't tell them apart). On their own line or in a list of links: underlined on hover |
| Current location | Nav item lifts onto the raised plane, semibold; breadcrumbs name stage and module |
| Selected (map) | 2px ring in the module's stage hue (`ringStrong`), `aria-pressed="true"` |
| Previewed (map hover/focus) | 1px stage ring, connected edges lit, unrelated modules dimmed to 35% |
| Disabled | 50% opacity, `not-allowed`, no hover change; menu items say why |
| Loading | Skeleton (`skeleton` utility), `Button loading`, route progress bar, status dot pulse |
| Invalid | `aria-invalid="true"`: red border and outline, message linked by `aria-describedby` |

## 6. Icons

**Lucide** only, stroke 1.75. 16px in controls, 14px in small controls, badges and map nodes. Module icons appear in their stage hue. Decorative icons get `aria-hidden`; icon-only buttons need an `aria-label` and usually a `Tooltip`.

## 7. Components

`src/components/ui/`: primitives whose source came from **shadcn/ui** (or follow its pattern over Radix), restyled for Axiom. We own this code.

| Component | Variants / parts | Use |
|---|---|---|
| `Button` | `primary` (one per region), `secondary` (raised, default), `outline`, `ghost`, `destructive`, `link`; sizes `sm`, `md`, `lg`, `icon`, `icon-sm`; `loading`; `asChild` (link styling works too) | Actions |
| `Input`, `Label` | — | Single-line entry |
| `NativeSelect` | — | A styled native `<select>` matching `Input` (Session 2.6): keyboard, type-to-select, screen readers and the mobile picker come from the browser. For short lists of plain options; use a custom listbox only when options need rich content |
| `Textarea` | — | Multi-line entry; grows with its text (`field-sizing: content`), 80–320px |
| `AlertDialog` + `Content`, `Title`, `Description`, `Footer`, `Cancel`, `Trigger` | — | Radix AlertDialog on the overlay plane. **Only** to confirm irreversible actions: focus starts on Cancel, Escape cancels, no click-outside dismissal. Keep it open while the action runs, so failures show in it |
| `Badge` | `neutral`, `primary`, `success`, `warning`, `danger` | Status or category |
| `Card` | Header, Title, Description, Action, Content, Footer | A self-contained object on the raised plane |
| `Kbd` | — | Shortcut hints (hide on touch layouts) |
| `Tooltip`, `TooltipProvider` | `label`, `shortcut`, `side` | Radix Tooltip |
| `DropdownMenu` + `Content`, `Item`, `Label`, `Separator`, `Trigger` | — | Radix menu: arrow keys, typeahead, Escape |

Shared, outside `ui/`:

| Component | Where | What |
|---|---|---|
| `AxiomMark`, `Wordmark` | `components/brand/` | Logomark and name |
| `CommandPaletteProvider` | `components/command/` | Ctrl/⌘ K palette. `useCommandPalette()`, `MOD_KEY` in `command-palette-context.ts` |
| `Toaster` | `components/feedback/` | Toasts. `useToast()` in `toast-context.ts` |
| `SideNav`, `NavItem`, `Toolbar`, `SearchTrigger`, `ProfileMenu` | `components/navigation/` | Navigation by stage; sheet toolbar (breadcrumbs, theme); sidebar search; who is signed in, preferences, sign out |
| `PageHeader` | `components/` | Context (icon + meta) → title → description, plus contextual actions |
| `EmptyState` | `components/` | Empty regions with a preview and next actions |
| `ErrorNotice` | `components/` | A failed load in place of its content: what failed, why (`ApiError`; network errors say to start the backend) and **Try again**. `role="alert"` |
| `ModuleGlyph` | `components/` | A module's icon on a stage-tinted raised tile |
| `LoadingScreen` | `components/` | First-load fallback |
| `ResearchMap` | `features/research-map/` | The dashboard instrument (below) |

Adding another shadcn component: `pnpm dlx shadcn@4.24.1 add <name>`, then restyle to the tokens: remove `dark:` variants (themes come from tokens), off-scale radii and `ring-*` focus styles, use the type roles, and check it on `/design-system` in both themes.

### The research map

- **Layout from meaning:** Research Library is a rail along the bottom ("the shared data foundation"), AI Research Agents a rail along the top ("act on any module"). The other eight modules sit between, left to right in the order work flows, on three rows, over the four stage bands.
- **Routing:** every edge is an explicit orthogonal route with 12px rounded corners (`ROUTES` in `ResearchMap.tsx`), ending in a chevron. Each edge has a casing in the surface color, so the one crossing the topology forces (Experiments → Library under Visual Lab → Workspace) reads as a bridge. Small dots ("taps") mark where edges meet a rail.
- **States:** idle, previewed (hover/focus), selected, dimmed; see §5. The readout below the map describes the previewed module and, when one is selected, offers Clear and Open.
- **Keyboard:** the map is one Tab stop (roving tabindex). Arrow keys move to the nearest module in that direction; Enter or Space selects; Enter on the selected module opens it (so does double-click); Escape clears. Selections are announced.
- **Small screens:** the map becomes a list of modules.

## 8. Layout archetypes

`AppLayout` provides only the frame (chassis, sidebar, sheet, toolbar, providers). Each page picks one archetype inside the sheet; the archetype per module is in `modules.ts` (`layout`).

```
chassis ─────────────────────────────────────────────────────
│ ▲ Axiom       ┌ sheet ────────────────────────────────────┐
│ [Search  ⌘K]  │ Axiom › Understand › Reader          ☼   │
│ ▣ Dashboard   ├───────────────────────────────────────────┤
│ • Collect     │                                           │
│   Discovery   │   the page's archetype                    │
│   Library     │   (document, reader, canvas or console)   │
│ • Understand  │   scrolls inside the sheet                │
│   ...         │                                           │
│ ● API ● DB    │                                           │
│ (◯) Local ⇅   └───────────────────────────────────────────┘
```

**Only the sheet's inner area scrolls.** The column holding the sheet is pinned to the viewport (`md:h-dvh md:min-h-0`; a grid item is otherwise at least as tall as its content, which made the whole document scroll), and the sheet uses `overflow-clip`, which clips like `hidden` but can't be scrolled by `scrollIntoView` or find-in-page.

| Archetype | Modules | Shape |
|---|---|---|
| **Document** | Discovery, Library, Research Intelligence, Gap Intelligence, Workspace | Padded, left-aligned, width-limited column (`DocumentLayout`; `wide` for tables and the dashboard) |
| **Reader** | Intelligent Reader | `ReaderLayout`: the reader's toolbar, then the paper on a recessed desk beside a side panel; fills the sheet's height, desk and panel scroll separately |
| **Canvas** | Research Graph, Visual Lab | Full-bleed inside the sheet on `bg-field`; tools and inspector float on the overlay plane |
| **Console** | Experiment Lab, AI Research Agents | Dense, resizable panes: runs, metrics, logs (monospace), 28px controls |

`DocumentLayout`, `ReaderLayout` and `CanvasLayout` (Session 4.3: toolbar, a `bg-field` stage and a 23rem panel that fill the sheet's height at `lg` and scroll separately; one column below) exist, and `ConsoleLayout` (Session 4.7): a header, then a 19rem ledger on the sheet beside the main pane on `bg-field`, each scrolling on its own at `lg`; below, the ledger comes first. Panes aren't resizable yet. The Visual Lab's canvas keeps its controls in the side panel rather than floating overlays, because the panel holds explanations as long as the controls.

## 9. Writing

Sentence case. Plain verbs that say what happens ("Upload a paper", not "Submit"). An action keeps its name in its feedback. Errors say what happened and what to do. Empty states say what will be here and how to start. No middle-dot meta strings, no all-caps eyebrows, no decorative numbering, no arrows appended to button text.

## 10. Module patterns

### Research Workspace (Session 2.3)

- **Composer** (`WorkspaceComposer`): creation happens in place at the top of the list, as a raised field that echoes the dashboard's command field: name it, press Enter. A description field opens once there's a name (Ctrl Enter creates from it). The composer is the module's one bold element; the rest stays quiet.
- **Ledger** (`WorkspaceLedger`): a list of records is **one raised panel with divided rows**, not a grid of separate cards. Each row is a single link: name (`type-subheading`), "Edited …" (`type-meta`, exact time in `title`), one line of description. Rows created in this view carry a `New` badge.
- **Detail header:** context row (module glyph + name, with Edit and Delete on the right) → title → description (`type-lead`) → a `dl` of Created / Edited. Editing swaps the header for a form in the same place, and focus returns to Edit afterwards.
- **States:** skeleton rows while loading, `EmptyState` when empty, `ErrorNotice` on failure, toasts for outcomes, field-level messages for conflicts. Nothing is sample data.
- **Narrow screens:** in flex rows, give inputs `w-0 flex-1`. An `<input>` otherwise contributes its default ~20-character width to the row's minimum size, and since the sheet clips overflow (`overflow: clip`), the excess is silently cut off rather than scrollable.

### Research Library (Session 2.6)

- **Intake** (`UploadIntake`): the module's one bold element, the counterpart of the workspace composer. A raised panel at the top: a stage-tinted upload glyph, "Drop PDFs here to add them", the limit, and **Choose PDFs** (primary). On drag-over it takes a signal outline and says "Drop to add these files". "Also add to" (a `NativeSelect`) picks a workspace; it defaults to the workspace the Library is filtered by. Files waiting or uploading are rows inside the intake: name, "752 KB of 2.1 MB", a 4px track filled in the Collect hue (`role="progressbar"`); refused files show the reason in red with Dismiss (and Try again only when another attempt could succeed: network or server errors).
- **Catalogue** (`PaperCatalogue`): the ledger pattern for papers. Each row is one link and reads like a catalogue entry: title (`type-subheading`, two lines, the `New` badge in its text flow), then authors ("… and 5 more"), then facts about the copy (Added …, pages, workspaces with a folder glyph), with the processing state on the right.
- **Processing state** (`PaperStatus`): a 6px dot and a few words. Finished papers stay quiet (success dot, muted words: "Text extracted"); work in progress uses signal blue and pulses ("Waiting to be read", "Reading text"); failures are red and name the reason briefly ("Password protected", "Scanned, no text layer"). Words always carry the meaning.
- **Detail page:** context row (module glyph, **Open PDF** as the primary action) → title (`type-title`) with its provenance in `type-meta` beneath ("From the first page's layout, medium confidence") → authors (`type-lead`) → a two-column `dl` of facts (status, added, pages, file, DOI and arXiv as external links with their provenance, workspaces as links) → Abstract → Text extraction → Extracted text. Values the user entered carry no provenance note.
- **Text extraction section:** while pending, a sweeping Collect-hue track ("This page updates by itself when it's done"); on failure, a danger panel with the server's reason and a reminder that the PDF can still be opened; when complete, a one-line summary, warnings (warning icon), "Detected but not applied" (a raised `dl` of each value with its source, confidence and why it wasn't used) and a disclosure explaining the confidence levels.
- **Extracted text:** loaded only on **Show text**; pages as an ordered list, each headed "Page N" with a hairline rule, in `type-body` with preserved line breaks. It is the raw extraction for checking, not a reading view (that's the Reader).
- **Feedback:** one toast per upload batch ("Paper uploaded" with the title, or "6 papers uploaded"); "Extraction started" after a retry; empty states for an empty library, an empty workspace filter and an unknown workspace or paper.

### Research Library: finding and organizing (Session 2.7)

- **Catalogue toolbar** (`CatalogueToolbar`, `role="search"`): a full-width search field (search glyph, clear button with a tooltip, Enter searches at once, Escape clears) above one even row of three `NativeSelect`s: status ("Any status"), workspace ("All workspaces"), sort ("Newest first", "Oldest first", "Title A to Z", "Title Z to A"). They wrap on a phone. The count beside the heading becomes "N found" while searching or filtering and is announced (`role="status"`).
- **No results:** a `SearchX` empty state naming the query ("No papers match “zzzz unicorn”"), what search looks at, and **Clear search and filters**. **Invalid link:** "This view can't be shown", the statuses and sorts that do exist, and **Clear filters**.
- **Detail actions:** Read (primary, opens the Reader; Session 3.1), Open PDF and Edit details (secondary), Delete (destructive), in the context row. Editing replaces the header with a raised form (title, authors one per line, year + venue, DOI + arXiv ID, web page, abstract), **Save details** / Cancel, a note that saved values are the user's, and errors in one `role="alert"` line. Focus returns to Edit details afterwards.
- **Workspaces on the detail page:** each workspace a link with a small remove button (tooltip "Remove from workspace"); below, "Choose a workspace" + **Add**. Toasts: "Added to …", "Removed from …".
- **Detected but not applied** rows carry **Use these authors** / **Use this DOI** (secondary, small); using one makes it the user's value and the row disappears.
- **Delete paper** confirmation (`AlertDialog`): names the paper and what goes with it (details, extracted text, stored PDF, workspace links), "This can't be undone", **Delete paper**.

### Intelligent Reader (Session 3.1)

- **Planes:** the reader's toolbar and the side panel sit on the sheet; the pages sit on a recessed **desk** (`bg-muted`, the well); each page is **paper** (`bg-paper`, white in both themes, `shadow-raised`). Paper isn't recolored for the dark theme: a printed page is white, and recoloring figures or highlights would misrepresent the document.
- **The one bold element:** a 2px reading-position track along the toolbar's bottom edge, filled in the **Understand** hue from the first page to the current one. It's decorative (`aria-hidden`); the page field says the same in words.
- **Toolbar** (48px, one row): back to the record (icon button, tooltip), the title (`type-subheading`, truncated, full title in `title`), then page navigation (Prev, a 44px numeric field "N", "of 15", Next; the field selects on focus, Enter or blur goes, Escape cancels, out-of-range values clamp), zoom (Zoom out, a `NativeSelect` with "Fit width (91%)", "Fit page", 25–400%, Zoom in; tooltips name Ctrl − / Ctrl +; hidden below 640px), and after a divider: open in the browser's viewer, and the panel toggle (`aria-pressed`).
- **Desk:** pages centered with 24px padding and 16px gaps; wider pages scroll sideways. A page not yet drawn shows its number in `paper-foreground` at its center. The desk is focusable ("Document pages"), so arrows, Page Up/Down, Space and Home/End scroll it; its focus outline is inset.
- **Panel** (22rem): title (`type-heading`), authors, a `dl` of year, venue, pages, DOI and arXiv (external links), added; a note when values were filled in automatically ("Check them against the paper, and correct them on its record"); the abstract; "Edit details and workspaces" → the record. Open by default at ≥ 1280px; beside the desk at ≥ 1024px, sliding over the desk below that. Notes will join it later: nothing appears there before it works.
- **Text selection** on a page uses the highlighter at 45% so the printed ink shows through.
- **States:** a blank paper with "Opening the PDF", a bytes progress track in the Understand hue and "1.2 MB of 2.1 MB" while loading; `EmptyState` on the desk for a password-protected PDF (offers the browser's viewer, which can ask for the password), a damaged file (browser's viewer + the record), a missing stored file (Try again + the record), an unreachable API (Try again), and anything else (the message + Try again); "Paper not found" and "This paper has no PDF" in a document layout.
- **`/reader`:** the module header (glyph, stage, title, description) and a ledger of the 50 most recent papers with a PDF (title, then authors, pages and date), each row a link; an empty state pointing to the Library.

### Reader questions and citations (Session 3.7)

- **Panel tabs:**
  - *Details* and *Ask*, in a 44px sticky bar with the close button;
  - the selected tab has a 2px Understand-hue underline, and arrow keys move between tabs;
  - two toolbar toggles: *Ask this paper* (`MessageSquareQuote`) and *Paper details* (`PanelRight`), each `aria-pressed`;
  - the panel is now 24rem.
- **Ask view:**
  - label "Ask about this paper" (`type-subheading`), a `Textarea` (Enter asks, Shift+Enter adds a line), a primary **Ask** button with `loading`;
  - a hint: "Answers use only this paper's text. Each question uses one request of the free AI quota";
  - when empty, an `EmptyState` ("Answers cite the paper") with four starter questions as links. They *fill* the box and never ask, because each question spends quota;
  - answers newest first: the question in `type-subheading`, then a `role=status` line and skeleton bars while it's answered.
- **Answer:** claims in `type-body`. List items use "–" or "1." markers in `subtle-foreground`. Only `**bold**` is rendered from markdown; everything else is plain text.
- **Citation marker** (the one bold element here): a 16px chip, `bg-stage-understand/12`, `text-stage-understand`, `type-meta` tabular figures, raised slightly, after the sentence it supports.
  - Tooltip: "Source 2: p. 3, 3.1 Encoder and Decoder Stacks".
  - Accessible name: "Source 2, page 3: go to the page".
  - A click opens the page, and the matching source card gets a 3px **highlighter** inset bar.
- **Unsupported, said in words** (`type-meta text-warning`, `TriangleAlert`), never colour alone:
  - "no source cited" after an uncited statement, which also gets a dotted warning underline;
  - "41.8 isn't in source 3";
  - "quotation not found in source 3";
  - "[12] isn't a source".

  A statement that the paper lacks the information is set in `muted-foreground`.
- **Status:** a `Badge`: "Partly answered" (warning), "Not covered by this paper" (neutral), "Cut off" (warning). A fully answered answer has no badge.
- **Attribution line** (`type-meta`, `subtle-foreground`, above a hairline): "3 of 4 statements cite a passage. A citation shows where the answer says a statement comes from; it isn't checked to support it. Open the page to confirm." The server's notes follow in warning.
- **Cited passages:** cards (`bg-card`, hairline border). Each has the number chip, then the page link in `primary` and the section, then the passage's own text (240 characters, "Show the whole passage" to expand).
- **Passages given but not cited:** behind a disclosure, "7 more passages were given to the AI, not cited", as page links only. They are never shown as citations.
- **Never shown:** "verified", "grounded", similarity scores, a citation for a passage that wasn't cited.

### Research Intelligence: paper analysis (Session 3.8)

- **Index** (`/intelligence`, document archetype): the module header, then a ledger of Library papers. Analyzed ones come first, as "Analyzed <date>, N of 10 aspects found" (plus "out of date"). A decorative 10-tick **aspect bar** on the right uses the Understand hue, warning when stale; the text says the same in words.
- **Analysis page** (`/intelligence/:paperId`, wide document):
  - `PageHeader`: module link and stage, the paper title, Read and Analyze again (an `AlertDialog`: "replaces this one; if it fails, this one stays; uses quota; results can differ").
  - Then **Provenance** between hairlines, at reading width: date, model, "from 18 of 31 passages (pages 1–5, 7–10)", and what is and isn't checked. A stale notice sits there in warning.
- **The one bold element, the evidence ledger:**
  - a 13rem sticky jump list of the ten aspects with a status mark: a filled Understand dot (found), a hollow ring (not found), `TriangleAlert` in warning (unsupported), each with its item count;
  - above it, "Found N of 10 aspects";
  - it reads as a checklist of what this paper covers, before any reading.
- **Sections** (`type-heading`, `scroll-mt-6`, text capped at `max-w-reading`):
  - each item is the **label** in semibold with a period, then the text, then **page references**: 20px chips reading "p. 4", `bg-stage-understand/12`, filled when open;
  - inferred items get a neutral `Badge` "Interpretation";
  - flags in warning text: "6.43 isn't in source 18: check it on the page".
- **Evidence** (opened by a page reference): a card with the highlighter inset bar, "p. 7, 4.2 SQuAD v1.1", the passage's own text (scrolls past 12rem), and "Open page 7 in the Reader".
- **Not found:** a dashed-outline line with `CircleDashed`: "Not found in the passages analyzed." plus, in subtle text, "The model noted: …". Never "the paper doesn't say".
- **Unsupported:** never listed as findings. They sit behind a warning disclosure, "N statements cited no passage, so it isn't shown as a finding", indented with a warning rule.
- **States:**
  - not analyzed: an `EmptyState` with Analyze paper and the time and quota cost, or "isn't ready" with a link to the record;
  - generating: a `role=status` line ("Finding the passages for each of ten aspects… 10 to 30 seconds") over a ledger-and-sections skeleton;
  - re-analyzing: the old analysis dims under `aria-busy`;
  - failures: `ErrorNotice` ("The previous one is still shown");
  - success: a toast ("Paper analyzed" / "Analysis updated").

### Research Intelligence: comparing papers (Session 3.9)

- **Selection** on `/intelligence`:
  - a native checkbox (`accent-primary`) in a 44px column on each analyzed row; unanalyzed rows have none;
  - the row's letter tile shows the order chosen (A, B, …);
  - Compare (primary, small) is disabled under two; boxes disable at five;
  - below the papers, **Comparisons** list each one's papers with their letters, then "Compared <date>: N differences, M similarities".
- **The paper letter (`PaperMark`)** is the comparison's one bold device:
  - a 20px tile in the display face, filled (`bg-foreground`) when a paper is involved, hollow (border) when not;
  - each statement opens with a strip of all the compared papers' tiles, so *which papers a claim is about* reads before the claim;
  - the legend, matrix headers and evidence columns repeat the tiles.
- **Statements**, grouped per dimension in the order Conflicting findings, Differences, Similarities, each under a small `type-subheading` with a Lucide icon (`Zap`, `EqualNot`, `Equal`):
  - conflicts sit behind a `destructive/50` left rule and are counted in the ledger ("No conflicting findings" or "N conflicting findings");
  - the evidence chip reads "Evidence: A p. 7; C p. 4" and wraps on narrow screens;
  - opened, it shows **each paper's cited passages side by side** (two columns from md), each with "Open page N in the Reader". This is where cross-paper attribution errors are visible.
- **Missing information is drawn as missing:**
  - matrix cells with nothing found have a hollow tile and "Not found in the passages analyzed.";
  - a dimension with no supported statement shows a dashed `CircleDashed` line written by code, never the model's note: "Only Paper C's analysis found limitations, so there's nothing to compare. Missing information isn't counted as a difference."
- **Failed statements** sit behind a warning disclosure ("N comparisons failed the evidence checks…"), each with its reasons in words ("cites only Paper B; names Paper A without citing it.").
- **Matrix:** "Each paper's analysis", one column per paper (`md:grid-cols-[repeat(var(--papers),…)]` with an inline `--papers`, never a class built from a string), with hairline gaps on a raised card; on phones the columns stack.

### Research Discovery (Session 4.1)

- **Layout:** document archetype, `wide`. The search panel and abstracts keep the reading width (`max-w-reading`); results get the page width, so each row's facts and actions sit side by side.
- **The search panel** is the page's one bold element: a raised card holding two segmented controls and the field.
  - Source: OpenAlex | arXiv. Search in: Topic | Title | Author | Keywords.
  - Each segmented control is **native radios** (`sr-only`) inside labels, on a `bg-muted` track. The chosen option lifts onto the raised plane (`bg-card shadow-raised`, semibold). Keyboard focus shows the ring on the label (`has-[:focus-visible]`), and arrow keys move between options.
  - A 40px field on the sheet plane inside the card; the primary button names the source ("Search arXiv").
  - One `type-meta` line under it says what the source holds and what the mode searches.
  - Searching happens only on submit: every external search spends a budget, so there's no search-as-you-type here (unlike the Library's local search).
- **Results** reuse the Library catalogue's language: one raised panel, hairline dividers, a row per paper.
  - **Title** (`type-subheading`) links to the paper's page in a new tab, with a small `ExternalLink` icon.
  - **Authors:** "and N more"; "and more than N more" when the source cut the list.
  - **Facts** in `type-meta`: date, venue, "Cited 2,216 times", type.
  - **Identifiers** (DOI, arXiv) are links in the mono face, `break-all`.
  - **Abstract:** two lines with "Show the abstract" (`aria-expanded`).
  - **Actions** sit in a 176px column on the right from md, and below the text on phones.
- **What's missing is said, never left blank:**
  - "No abstract from OpenAlex.";
  - "No authors given by arXiv";
  - "No PDF listed by OpenAlex";
  - under a listed PDF, "A free copy is listed; checked when saved" (arXiv: "Free PDF from arXiv");
  - 1 January dates are shown as the year, because the source's `YYYY-01-01` usually means "year only".
- **Saved papers:** a `success` badge "In your Library" (`LibraryBig`) and "Open its record". Saving toasts "Saved to Library", or "Saved with the PDF" with "Its text is being read now". A failed PDF toasts `warning` "Saved without the PDF", with the server's reason.
- **Failures:**
  - a rate limit or a spent budget is an `EmptyState` with a `Timer` icon in `text-warning`, the server's explanation, "Try again", and "Search <other source> instead";
  - an impossible search (422) explains itself;
  - anything else is an `ErrorNotice` with retry.
- **Counts:** "1–20 of 285,980 in OpenAlex", plus ", from a search moments ago" when the server answered from its cache. Past the first 1000 results the pager says to refine the search.

### Research Gap Intelligence (Session 4.2)

- **The scope frame comes first.** Above every gap, "What these gaps are based on" says how many papers, from which workspace, published when. It also says what a gap means here: "these papers don't address it. It says nothing about research outside them." It lists the lettered papers, those left out (not analyzed), how many passages were read, and a **coverage table** (aspects × papers: a filled `stage-create` dot where the analysis found the aspect, a hollow ring where it didn't, captioned "a hollow mark means the passages analyzed don't mention it, not that the paper lacks it").
- **The evidence level is the page's one bold device:** a `LevelMark` of three rising bars (3 = stated by the papers, 2 = pattern across papers, 1 = hypothesis, lit bars in `STAGE_STYLES.create.bg`), always with its label, and the gap's left rule:
  - stated: solid, `border-stage-create`;
  - pattern: solid, `border-subtle-foreground`;
  - hypothesis: **dashed**, `border-subtle-foreground`.

  The level is never colour alone. The three levels are defined in words under the scope.
- **A gap** reads in order: the level, the `PaperMark` strip (filled = cited), the title (`type-subheading`), the description, "Why it was identified:" (bold lead-in, muted text), "A question to investigate" on a `bg-muted` inset, then flags in `text-warning` with a `TriangleAlert`, each a full sentence ("It says “these five papers”, but 4 papers were read."). A lowered level says why ("The model marked this as stated; a research opportunity is always shown as a hypothesis.").
- **Evidence** opens each cited paper's passages side by side (as in comparisons), each with "Open page N in the Reader". **Search the wider literature** (Lucide `Telescope`) opens Discovery with the gap's keywords: the page's answer to "has anyone done this?".
- **Kinds** are sections in a fixed order with a sticky ledger (counts, `tabular-nums`): Repeated limitations, Underexplored directions, Methodological weaknesses, Conflicting findings, Research opportunities. An empty kind says what would count ("Results on different data or settings aren't conflicts.").
- **Failed suggestions** sit behind a warning disclosure, as in comparisons. **"What each paper states"** is a hairline grid of panels (1 / 2 / 3 columns), each paper's own stated limitations and future work with page chips: the layer with no synthesis.
- **Choosing the corpus** (`/gaps`): a `Segmented` control (A workspace | Papers I choose). A workspace shows its papers oldest first, with unanalyzed ones dimmed, "Not analyzed: left out" and an Analyze link. By hand, checkboxes are lettered in the order chosen, as in comparisons. The reason it can't run is said in `text-warning`, and an existing analysis of the same set is offered before spending quota.
- **Shared now:** `PaperMark` moved to `components/PaperMark.tsx`, and the segmented control to `components/ui/segmented.tsx` (`Segmented`: native radios in labels on a `bg-muted` track, the chosen one lifted to `bg-card shadow-raised`).

### Data visualization (Sessions 4.3–4.4)

- **Data colors are their own tokens**, never stage or status hues:
  - categorical `data-1` (blue), `data-2` (orange), `data-3` (aqua), always in that order (`SERIES` in `components/viz/color.ts`);
  - sequential `seq-lo` → `seq-hi`, where the low end recedes into the surface (light in light, dark in dark);
  - diverging `div-neg` / `div-mid` / `div-pos`, with a neutral midpoint.

  Ramps are mixed in OKLab (`color-mix`), so they follow the theme with no JavaScript. In light, `data-2` and `data-3` are under 3:1 against the surface, so a series always has a visible label as well.
- **Marks:** 2px lines, thin bars with a 4px rounded data end, a 2px surface gap between heatmap cells (when cells are ≥ 14px), and a surface-coloured ring around a path drawn over a fill. Axes and grids use `input` / `border`. Text uses text inks, never the series color.
- **Every chart has a hover layer and a table:** `LineChart` has a crosshair at the nearest x; `Heatmap` and `BarList` have a tooltip per mark. Each has "Show the numbers" (`NumbersTable`, a `<details>` with a real table). Charts with 2+ series have a legend. A threshold is a dashed rule, and bars below it are hollow.
- **Controls:** `NumberControl` pairs a slider (linear or logarithmic) with an exact field committed on Enter or blur (Escape cancels); `ChoiceControl` (`Segmented`), `ToggleControl` and `Readout` (a `dl` with `tabular-nums`). `Explanation` holds teaching text in `type-body`.
- **Equations** are KaTeX (`Equation`), display or inline. A display equation scrolls sideways rather than overflowing; keep each one short, and split a long derivation into lines.
- Shown on `/design-system` ("Data visualization"), computed from a real function.

### Visual Lab (Sessions 4.3–4.4)

- **The index** (`/visual-lab`) is a numbered ledger (it's a real sequence, a suggested order): an icon tile, the title, a summary, and "You can change …".
- **A visualization** uses `VizLayout`:
  - the toolbar has back, the title, "N of 5", a copy-link icon button ("Link copied") and Reset ("Reset to the defaults");
  - the stage holds the figures on raised cards;
  - the panel has Settings, the live readout, the math, then `Explanation`s, and previous/next links.
- **Interaction is direct where it means something:** drag the start point on the loss surface or the input on the network's output map; select a token, a weight or a Transformer part (HTML buttons or `role=button` SVG groups with Enter/Space and a focus ring). Every direct interaction also has a control in the panel.
- **Honesty in the frame:**
  - toy numbers say they are toy ("hand-set, not trained");
  - the RAG demo says it matches words, not meanings;
  - the generation stage explains, and never shows a made-up answer;
  - a stage not yet computed shows "?", not a placeholder number.

### Visualization recommendations (Session 4.5)

- **"In the Visual Lab"** appears in two places:
  - the analysis page (`type-heading`, after the ten aspects), with a one-line pointer under the provenance ("3 Visual Lab visualizations explain methods found in this analysis. See them");
  - the Reader's details tab (`type-subheading`, compact, above the abstract).
- **A card per visualization:** the icon on a `create` stage tint, the title as the link, the fit in `type-meta` ("Shows a method this paper uses" or "Background for this paper’s methods"). Then each concept, with a left rule: its name (", background" when it is), the analysis quote with its aspect and pages and the matched words in `strong`, then the relation in `text-muted-foreground`.
- **Compact:** the title link and one line, "Shows self-attention and multi-head attention; background for attention mechanisms". Names keep their case (`inlineName`: TF-IDF, the Transformer). Then the disclaimer and "Why each is suggested", which lands on the analysis page's section.
- **Always the disclaimer:** "These explain each idea on small, hand-set examples. None of them reproduces this paper’s model, data or results."
- **No match:** a sentence, what the analysis named, and "See all visualizations". **Not analyzed:** a sentence and "Analyze it" (a link, never an action that spends quota).

### Research Graph (Session 4.6)

- **The canvas archetype.**
  - The toolbar holds the title, the scope (a `NativeSelect`), a count of what's drawn, the kind filters and "Only what links two or more papers".
  - A one-line `role=status` note says what is hidden and why.
- **Marks:** shape tells the kind, never colour alone.
  - Papers: `data-1` squares. Models and techniques: `data-2` dots. Datasets: `data-3` diamonds.
  - Topics: neutral rings. Concepts: dashed rings. Metrics: hollow squares. Authors: small neutral dots.
  - Filled marks have a 2px `field` ring, so overlapping marks stay apart.
  - Citations are `data-1` arrows; a model named only as a baseline has a dashed line.
- **Interaction:**
  - Selecting a node lights its links and dims the rest to 25%. A selected node has a `primary` ring.
  - Hit areas are 7px larger than the marks.
  - Labels are `type-meta` with a halo in the stage's colour. Papers are always labelled; other nodes when selected, hovered, linked to the selection, or zoomed in. Labels are cut at 36 characters (22 below 640px) and shown whole when selected.
- **Filter chips** are toggle buttons (`aria-pressed`). On: a raised `card` with the mark. Off: a dashed outline with a faded mark. Each shows its count, and is disabled at 0.
- **Zoom controls** sit bottom-left on a raised `card`: zoom in, zoom out, fit (icon buttons with Tooltips).
- **The inspector:**
  - Find a node: search, with results showing the mark and the kind.
  - The node: the kind's mark and name in `type-meta`, the name in `type-heading`, other spellings, and where the kind comes from.
  - For a paper: Read (primary), Library record and Analysis, then a facts list (analysis, OpenAlex, reference list).
  - Its links, grouped by relation ("Cites", "Used by", "Topic of"), each with a count. Every link has its evidence: the source line in `type-meta`, and the quote with the matched words in `strong`.
  - Without a selection: what the graph is built from (coverage per source), the OpenAlex lookup, and the legend.

### Experiment Lab (Session 4.7)

- **The console:**
  - The header holds the experiment's name (`type-heading`), its model and dataset, and its design as a definition list (hypothesis across both columns).
  - Then the view switch (`Segmented`: Runs, Compare runs) and a one-line note: these are records the user reports.
  - The ledger lists runs as rows: name, status mark, the first metric's final value (name in mono), and when. The selected row is a raised `card` with a `primary` ring; in the comparison, rows are checkboxes.
  - The main pane stacks raised `card` sections on the field: the run header (name, status, times, lineage, copy, delete), Status, Configuration, Results, Name and notes.
- **Status marks:** an icon and a word in a `Badge`, never colour alone.
  - planned: neutral, dashed circle;
  - running: primary, dotted circle;
  - completed: success, check;
  - failed: danger, cross;
  - cancelled: neutral, slashed circle.
- **Reporting a status:** radio cards (name and what it means), optional `datetime-local` times ("empty means now"), and a confirmation `AlertDialog` before a finished status, which says what is kept.
- **Records in mono:** parameter names and values, metric names and values use `font-mono` (the token is for code, parameters and identifiers). Each value shows its kind beside it (number, text, true or false).
- **Locked records:** a `Lock` icon with a sentence saying why ("Kept as recorded, because the run is finished") and what to do instead (copy it into a new run). The configuration becomes a table, not disabled inputs.
- **Comparison:**
  - A parameter table with each run's name and status as columns. A differing row has a `primary` left rule, a 6% `primary` wash and the word "differs".
  - Final values in a `BarList` per metric (one hue, labelled, the best row emphasized), with "Best recorded: …" in words. Negative values get a `NumbersTable`, because bars need a zero.
  - Curves in a `LineChart`, up to three runs in `SERIES` order by slot, so a run keeps its colour.
  - A sentence on what single runs can and can't show.
- **Copy:** "Record a run", "Report completed", "Copy into a new run", "Save results". Feedback toasts repeat the action ("Reported completed", "Results saved").

### Experiment execution (Session 4.8)

- **Two kinds of run, always labelled:** "Reported by you" or "Executed by Axiom" under the run's name, and a `Cpu` mark (with screen-reader text) before an executed run's name in the ledger. The header's note says what each kind means.
- **Queued:** a neutral `Badge` with an `Hourglass` icon, between planned and running.
- **The template form** (the main pane, `?view=run-template`): the same raised `card` sections as a run. Templates are radio cards (title and summary); each parameter has a mono label, an `Input` (or `NativeSelect` for a choice), and its description and bounds in words below it; an invalid value shows a `warning` line and disables **Queue the run**. Limits are a sentence with a `ShieldCheck` icon, not a spec table.
- **Worker status:** a `success` dot and a sentence when a worker is running; otherwise a `warning` line with `TriangleAlert` and the command to start one in an inline `code` chip.
- **Running:** a 6 px `progressbar` (a `muted` track, a `primary` fill, its width transition off for reduced motion) with the percent in `tabular-nums`, and **Cancel the run**, which becomes "Stopping" while the worker stops it.
- **How it ended:** a bordered box with the failure's short name (a `destructive` triangle when failed) and its detail sentence, and a line saying that nothing it reported was saved. The environment is a definition list like the run's times; the log is a `details` with a mono `pre` on the `field` surface.
- **Results of an executed run** are read-only: a table of final values (mono names, `tabular-nums`) and a `LineChart` per curve, in `SERIES[0]`.
- **Copy:** "Run a template", "Queue the run", "Cancel the run", "Run again with changes". Toasts: "Run 1 queued" (with whether a worker will pick it up), "Run 1 cancelled", "Stopping Run 1", "Not queued".

### AI Research Agents: the research workflow (Session 4.9)

- **The console:** the ledger lists workflows (workspace name, status mark, step n of m while running); the main pane has the status, the title (`type-heading`), **Resume** (primary, only when failed or interrupted) and **Delete**.
- **Status marks:** as the Experiment Lab's (icon and word in a `Badge`): waiting to start (neutral, hourglass), running (primary), complete (success), stopped (danger), interrupted (warning).
- **Steps are a real sequence**, so they are an ordered list joined by a vertical line, in the `orchestrate` hue once done: pending is a dashed circle, running a spinner (static under reduced motion), done a check, reused a `History` icon with the word "Reused", failed a `destructive` cross with the error on a `role=alert` line. An analyze step names its paper by letter (`PaperMark`); the full title is in the papers list beside.
- **The synthesis is a claim ledger, not a paragraph:** each sentence on its own line, then its statement ids as small mono buttons on an `orchestrate` 12% tint (`aria-pressed`; the chosen one in `primary`). A basis other than "stated" is a word in brackets after the sentence. Check flags are a `warning` line with `AlertTriangle`. Sentences that failed a check are in a `details` ("set aside"), struck through, with the reason.
- **Evidence:** a raised `card` aside, sticky beside the synthesis from 1280 px (it scrolls on its own), below it on narrower screens and scrolled into view when a statement is chosen. It holds the statement (its kind and source in `type-meta`), how it is known in words, then each paper's passages as `blockquote`s with an `orchestrate` left rule and "Open p. N in the Reader".
- **Honest gaps:** a paper no verified statement is about gets a `warning` line in the papers list, and "Recurring limitations" says when none recurred. Neither is hidden.
- **Starting it** (the workspace page): a raised fieldset of checkboxes, papers oldest first, each with its letter and whether its analysis is reused; the quota in a `role=status` line beside **Start the synthesis**.
- **Copy:** "Start the synthesis", "Resume", "Delete workflow". Toasts: "Workflow started", "Workflow resumed", "Workflow deleted".

