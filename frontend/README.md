# frontend/

The Axiom web client: **React 19 + TypeScript + Vite**, routed with **React Router 8**, styled with **Tailwind CSS 4** and components from **shadcn/ui**, managed with **pnpm**. Design tokens and rules: [`../docs/DESIGN_SYSTEM.md`](../docs/DESIGN_SYSTEM.md).

```bash
cp .env.example .env   # first time: sets VITE_API_BASE_URL (origin only, e.g. http://localhost:8000)
pnpm install
pnpm dev               # http://localhost:5173
pnpm lint              # oxlint
pnpm build             # tsc -b type-check + production build into dist/
```

## Layout

```
src/
  main.tsx               mounts <App />
  index.css              design tokens (colors, type, radius) + Tailwind theme + base styles
  app/                   App.tsx (RouterProvider), router.tsx (route table), modules.ts (module registry)
  layouts/               AppLayout (responsive navigation frame + <Outlet />), DocumentLayout (an archetype)
  pages/                 Dashboard, ModulePage (placeholder for all ten modules), NotFound, Error, DesignSystemPage (dev only)
  features/<name>/       a capability's UI + typed API calls (system-status today)
  components/ui/         design-system primitives: Button, Input, Label, Badge, Card (shadcn source, restyled)
  components/            shared presentational UI (PageHeader, navigation/NavItem + SideNav)
  hooks/                 shared hooks (useApiQuery, useDocumentTitle)
  lib/api-client.ts      the ONLY place that knows the API URL; ApiError
  lib/utils.ts           cn(): merge class names, resolving Tailwind conflicts
  types/                 shared types (ModuleDefinition)
```

## Routes

`/` Dashboard · `/discovery` · `/library` · `/reader` · `/intelligence` · `/graph` · `/gaps` · `/visual-lab` · `/experiment-lab` · `/agents` · `/workspace` · anything else → 404. All are generated from `src/app/modules.ts`. In development, `/design-system` shows every token and component state.

Imports use the `@/` alias for `src/`. Add shadcn components with `pnpm dlx shadcn@4.24.1 add <name>`, then restyle them to the tokens (see DESIGN_SYSTEM.md §5).

`VITE_` variables are embedded in the public JavaScript bundle. **Never put secrets in `frontend/.env`.**

See [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) §5 for the frontend architecture and §3.1 for the request lifecycle.
