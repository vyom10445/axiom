# Axiom — Launch readiness (Session 5.1, 2026-12-25)

A snapshot audit at commit `13e7105`, taken before Phase 5's integration work. How each part works is in [ARCHITECTURE.md](ARCHITECTURE.md), and the full deferred list is in [PRODUCT_OVERVIEW.md](PRODUCT_OVERVIEW.md). This file says only what is ready, what isn't, and in what order to fix it.

> **Update, 2026-12-25 (after Session 5.2):** B4, T1–T5, M1 and M2 are fixed (marked below). The user chose the order: landing page first, authentication in Session 5.6. No public deployment before 5.6.
>
> **Update, 2026-12-26 (Session 5.6):** B1 is fixed.
>
> **Update, 2026-12-26 (Session 5.8):** C1–C4 are fixed. The user chose a **public launch**, so every blocker below applies.
>
> **Update, 2026-12-26 (Session 5.9):** B2 is fixed: each user has a daily AI limit.
>
> **Update, 2026-12-26 (Session 5.10):** B5 is fixed, and every page passes axe-core's WCAG 2.2 AA rules in both themes.
>
> **Update, 2026-12-26 (Session 5.11):** ready to be put online for a few invited people (`docs/DEPLOYMENT.md`). A public launch still needs the rest of this list.

**Verdict:** ready for a **local, guided demo** today. **Not ready for public use**: there is no deployment, a shared AI quota too small for the public, and no password reset. The modules work. What's missing is what goes around and between them.

## What was checked

| Check | Result |
|---|---|
| Backend tests, no database | 352 passed, 2 skipped (the opt-in real-model tests) |
| Backend tests, database | 385 / 385 on an **empty** database; 25 fail on the dev database (B4) |
| Migrations | build from empty to `a49e24f9868e`; `alembic check` clean |
| `ruff`, `oxlint`, `tsc`, production build, frontend tests | clean |
| `pnpm audit --prod` | no known vulnerabilities (Python dependencies not audited) |
| Every route, dark / light / 390 px, with real data and with an empty account | no console errors, horizontal overflow or unlabelled controls |
| New user, production bundle, live services | workspace → arXiv search → save with PDF → processed in 16 s (model load included) → Reader → cited answer (3 s) → analysis (5 s) |
| Earlier browser scripts | 194 checks pass (experiments, execution, agents, graph, Visual Lab, recommendations); 5 scripts can't run (B5) |
| Isolation | 8 user-owned endpoints answer 404 to another user |
| Secrets | no `.env` in git history; no key in the frontend bundle |

Not checked: a live OpenAlex search, live *generation* of a comparison or gap analysis (today's runs reused stored ones), screen readers, browsers other than Edge, and load.

## Status by module

**Works** means the built scope works; what was deferred is in the last column.

| Module | Status | Main gap |
|---|---|---|
| Discovery | Works | No semantic search or recommendations. OpenAlex needs live testing |
| Library | Works | PDF upload only (no DOI, BibTeX or URL import), no tags or citation export |
| Reader | Works | No notes or highlights |
| Intelligence | Works | Comparison generation needs live testing |
| Graph | Works | Linked from papers, analyses and workspaces since Session 5.8 |
| Gaps | Works | A gap becomes a draft experiment since Session 5.8; no visualization of one |
| Visual Lab | Partial | Five explorations work; charts from papers, diagrams and export aren't built |
| Experiment Lab | Works on Windows | The worker refuses to run elsewhere (B3); no user code, by decision |
| Agents | Partial | One workflow; no cancel or approval points |
| Workspace | Works | Papers, syntheses, gaps and experiments (Session 5.8); no notes |

| Platform | Status |
|---|---|
| API, database, storage, background processing | Works locally, in one process |
| Semantic search across the Library (`POST /search`) | **Done** (Session 5.8): `/library/search` |
| Design system, themes, responsive layout | Works |
| Dashboard | Works (recent activity is real since the trust fixes) |
| Command palette | Works: modules, papers, workspaces, and a hand-over to the search inside papers (Session 5.8) |
| Authentication, accounts, sign-in | **Done** (Session 5.6). No password reset or email verification: Axiom can't send email yet |
| Landing page and product showcase | **Done** (Session 5.3): `/`, on real components and recorded real results; being redesigned as a dark gallery (static page done, 3D instrument to come). No sign-in (5.6) or legal pages yet |
| Onboarding | **Done** (Session 5.7): `/welcome`, four short steps, skippable and resumable; `/profile` edits the answers |
| Per-user limits on AI requests | **Not implemented** |
| Deployment, CI | **Not implemented** (browser tests: Session 5.10) |

## Issues, by importance

### Blockers for a public launch
- **B1. Fixed (Session 5.6). No authentication.** Accounts with server-side sessions (ARCHITECTURE §4.23); every module's endpoints need one. Records made before accounts move with `app.commands.account claim`. Still needed before a public launch: password reset and email verification, throttling that survives a restart, and a proxy limit on uploads (an unauthenticated upload is refused only after its body arrives).
- **B2. One shared AI quota. Fixed (Session 5.9): a daily limit per user, `AI_DAILY_REQUESTS`.** Still open: someone can make several accounts until email addresses are verified, and the free quota itself is too small for a public launch. Before: all users would spend the same free Gemini quota, with no per-user limit. One visitor could use up the day.
- **B3. Hosting constraints. Prepared for a small free trial (Session 5.11, `docs/DEPLOYMENT.md`), not deployed yet:** 374 MB of memory, files in the database, an invite code. Still open for a public launch: experiments on Linux, automatic backups, monitoring. Before: The API holds about 770 MB with the embedding model loaded (torch alone is 572 MB on disk). Files are on local disk. Processing and workflows run inside the API process. The Experiment Lab's worker is Windows-only, so on Linux hosting that feature needs a Linux sandbox or must say it's unavailable. For its size: each password check uses 64 MiB (Argon2) and nothing limits how many run at once, so a burst of sign-ins could exhaust a small server. Limit them when hosting is set up.

### Quality risks
- **B4. Fixed** (tests use `axiom_test`, ARCHITECTURE §6.1). ~~Tests share the development database.~~ 25 tests fail because of real rows (17 when Session 4.9 was logged), so a real regression could hide among them. A separate test database fixes it.
- **B5. Browser tests aren't in the repository. Fixed (Session 5.10):** `pnpm test:e2e`. Before: They live in temporary folders, and five (reader, analysis, compare, gaps, discovery) point at deleted papers or missing fixtures.

### Untrue or outdated statements in the app
These break the "never present fake functionality" rule, and are small fixes:
- **T1. Fixed.** Dashboard: "Nothing has happened yet", whatever the user has done.
- **T2. Fixed.** Dashboard: "PDF, DOI, arXiv ID or BibTeX" (only PDF); Discovery "by topic or meaning" (keywords); Visual Lab "Charts, diagrams and concept maps" (explorations).
- **T3. Fixed.** Experiment Lab: "Axiom doesn't run code" (it has run templates since Session 4.8).
- **T4. Fixed** (planned links are dashed; the real links from Intelligence and Gaps were added). Research map: agents act "on every module, with your approval" (no approval points); and five arrows with nothing behind them: Graph → Gaps, Gaps → Experiments, Gaps → Visual Lab, Experiments → Agents, Visual Lab → Workspace.
- **T5. Fixed.** Workspace: "as those modules arrive" (they have).

### Broken or missing connections
- **C1. Fixed (Session 5.8).** An experiment can belong to a workspace, but the workspace page never shows it. The API already filters by `workspace_id`.
- **C2. Fixed (Session 5.8).** Gap → experiment, the natural next step of the story, has no link.
- **C3. Fixed (Session 5.8).** No page links to the Graph.
- **C4. Fixed (Session 5.8).** The palette can't open a paper or workspace.

### Minor
- **M1. Fixed.** `/agents` has no `h1` when empty.
- **M2. Fixed** (removed). Unused code: `ModulePage`, `module-content.ts` and `ArchetypeBlueprint` (every module has its own page now). `module-content.ts` also holds outdated promises.
- **M3.** The backend README describes Session 1.x; the root README's status is one very long paragraph.
- **M4.** No screenshots. Licence **done** (AGPL-3.0, 2026-12-26; it also settles PyMuPDF's). Social preview text tags were added in 5.3; a preview image needs the public address.

**Duplication:** no duplicated services, models or endpoints. Features repeat small API slices (workspaces, papers) on purpose, because features don't import each other (ARCHITECTURE §5.1).

## Recommended order

| # | Work | Why here |
|---|---|---|
| 1 | **Done. Trust fixes:** test database (B4), T1–T5, M1–M2 | Small; every later session needs a green suite |
| 2 | **Done: authentication** (B1). **Done:** per-user AI limits (B2, Session 5.9) | Changes routing and the API client: cheaper before new pages exist. Decide the hosting target first, because cookies depend on the domains |
| 3 | **Landing page** at a public route, with the app behind sign-in | Its calls to action need sign-in to exist |
| 4 | **Showcase:** real Visual Lab explorations and recorded real results, labelled as such | Needs no account and spends no quota |
| 5 | **Done: integration:** C1–C4, a real activity feed, a search interface | Makes the ten modules one product |
| 6 | **Done: onboarding** | Guides users through the flows that step 5 finishes |
| 7 | **Done: accessibility pass** (Session 5.10). Still needed: a person using a real screen reader | After the last new screens |
| 8 | **Done: browser tests in the repository** (B5). Still to do: deployment (B3) | Needs approval for hosting |

## A safe demo today

Workspace "Transformers reading group" → its synthesis → evidence → Reader → Ask (1 AI request) → Graph → Gaps → Visual Lab → an executed experiment. Before starting: run the database, API, frontend and `app.commands.worker`, and ask one question to load the embedding model. The dashboard's activity panel is safe to show.
