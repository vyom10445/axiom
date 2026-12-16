# frontend/

The Axiom web client: **React 19 + TypeScript + Vite**, routed with **React Router 8**, managed with **pnpm**. Tailwind CSS and shadcn/ui arrive with the design-system session.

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
  app/                   App.tsx (RouterProvider), router.tsx (route table), modules.ts (module registry)
  layouts/AppLayout.tsx  sidebar navigation + <Outlet /> + system status
  pages/                 Dashboard, ModulePage (placeholder for all ten modules), NotFound, Error
  features/<name>/       a capability's UI + typed API calls (system-status today)
  components/            shared presentational UI (PageHeader)
  hooks/                 shared hooks (useApiQuery, useDocumentTitle)
  lib/api-client.ts      the ONLY place that knows the API URL; ApiError
  types/                 shared types (ModuleDefinition)
```

## Routes

`/` Dashboard · `/discovery` · `/library` · `/reader` · `/intelligence` · `/graph` · `/gaps` · `/visual-lab` · `/experiment-lab` · `/agents` · `/workspace` · anything else → 404. All are generated from `src/app/modules.ts`.

`VITE_` variables are embedded in the public JavaScript bundle. **Never put secrets in `frontend/.env`.**

See [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) §5 for the frontend architecture and §3.1 for the request lifecycle.
