# frontend/

The Axiom web client: **React 19 + TypeScript + Vite**, managed with **pnpm**. Tailwind CSS and shadcn/ui arrive with the design-system session.

```bash
cp .env.example .env   # first time: sets VITE_API_BASE_URL
pnpm install
pnpm dev               # http://localhost:5173
pnpm lint              # oxlint
pnpm build             # tsc -b type-check + production build into dist/
```

| File | Role |
|---|---|
| `index.html` | The single HTML page; loads `src/main.tsx` |
| `src/main.tsx` | Entry point: mounts `<App />` into `#root` |
| `src/App.tsx` | Initial Axiom page; shows the backend health status |
| `src/lib/api.ts` | `fetch` wrapper; the only place that knows the API base URL |
| `src/vite-env.d.ts` | Types for `import.meta.env` |

`VITE_` variables are embedded in the public JavaScript bundle. **Never put secrets in `frontend/.env`.**

See [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) for how the frontend talks to the backend.
