import { createBrowserRouter, type RouteObject } from 'react-router'
import { ErrorPage } from '@/pages/ErrorPage'
import { LoadingScreen } from '@/components/LoadingScreen'
import { APP_HOME, MODULES } from './modules'
import { PUBLIC_PAGE } from './session-context'
import { SIGN_IN, SIGN_UP, WELCOME } from './session-path'

// Each module's child route table. Every page is code-split: it loads on first visit,
// while the shell shows a progress bar.
const MODULE_ROUTES: Record<string, RouteObject[]> = {
  agents: [
    { index: true, lazy: async () => ({ Component: (await import('@/features/agents/WorkflowsPage')).WorkflowsPage }) },
    { path: ':workflowId', lazy: async () => ({ Component: (await import('@/features/agents/WorkflowsPage')).WorkflowsPage }) },
  ],
  discovery: [{ index: true, lazy: async () => ({ Component: (await import('@/features/discovery/DiscoveryPage')).DiscoveryPage }) }],
  library: [
    { index: true, lazy: async () => ({ Component: (await import('@/features/library/LibraryPage')).LibraryPage }) },
    // A static segment ranks above `:paperId`.
    { path: 'search', lazy: async () => ({ Component: (await import('@/features/library/SearchPage')).SearchPage }) },
    {
      path: ':paperId',
      lazy: async () => ({ Component: (await import('@/features/library/PaperDetailPage')).PaperDetailPage }),
    },
  ],
  graph: [{ index: true, lazy: async () => ({ Component: (await import('@/features/graph/GraphPage')).GraphPage }) }],
  'experiment-lab': [
    { index: true, lazy: async () => ({ Component: (await import('@/features/experiment-lab/ExperimentsIndexPage')).ExperimentsIndexPage }) },
    { path: ':experimentId', lazy: async () => ({ Component: (await import('@/features/experiment-lab/ExperimentPage')).ExperimentPage }) },
  ],
  gaps: [
    { index: true, lazy: async () => ({ Component: (await import('@/features/gaps/GapsIndexPage')).GapsIndexPage }) },
    { path: ':gapAnalysisId', lazy: async () => ({ Component: (await import('@/features/gaps/GapAnalysisPage')).GapAnalysisPage }) },
  ],
  intelligence: [
    { index: true, lazy: async () => ({ Component: (await import('@/features/intelligence/IntelligenceIndexPage')).IntelligenceIndexPage }) },
    {
      path: ':paperId',
      lazy: async () => ({ Component: (await import('@/features/intelligence/AnalysisPage')).AnalysisPage }),
    },
    // Static segments rank above `:paperId`, so /intelligence/compare is never read as a paper id.
    { path: 'compare', lazy: async () => ({ Component: (await import('@/features/intelligence/ComparisonPage')).NewComparisonPage }) },
    { path: 'compare/:comparisonId', lazy: async () => ({ Component: (await import('@/features/intelligence/ComparisonPage')).ComparisonPage }) },
  ],
  reader: [
    { index: true, lazy: async () => ({ Component: (await import('@/features/reader/ReaderIndexPage')).ReaderIndexPage }) },
    {
      path: ':paperId',
      lazy: async () => ({ Component: (await import('@/features/reader/ReaderPage')).ReaderPage }),
    },
  ],
  'visual-lab': [
    { index: true, lazy: async () => ({ Component: (await import('@/features/visual-lab/VisualLabIndexPage')).VisualLabIndexPage }) },
    { path: ':vizId', lazy: async () => ({ Component: (await import('@/features/visual-lab/VisualizationPage')).VisualizationPage }) },
  ],
  workspace: [
    { index: true, lazy: async () => ({ Component: (await import('@/features/workspaces/WorkspacesPage')).WorkspacesPage }) },
    {
      path: ':workspaceId',
      lazy: async () => ({ Component: (await import('@/features/workspaces/WorkspaceDetailPage')).WorkspaceDetailPage }),
    },
  ],
}

// Development-only routes. In a production build `import.meta.env.DEV` is the
// constant `false`, so Vite drops this array and the lazily imported page entirely.
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: 'design-system',
        lazy: async () => ({ Component: (await import('@/pages/DesignSystemPage')).DesignSystemPage }),
      },
      {
        path: 'brand',
        lazy: async () => ({ Component: (await import('@/pages/BrandPage')).BrandPage }),
      },
      {
        path: 'instrument',
        lazy: async () => ({ Component: (await import('@/pages/InstrumentPage')).InstrumentPage }),
      },
    ]
  : []

/**
 * The route table. `/`, `/signin`, `/signup` and the Visual Lab are public. Every other page
 * needs someone signed in (SessionGate) and renders inside AppLayout (via <Outlet />):
 *
 *   /signin, /signup         → SignInPage, SignUpPage (?next=<path to open afterwards>)
 *   /welcome                 → WelcomePage, outside AppLayout: a new account's first steps
 *   /app                     → DashboardPage
 *   /profile                 → ProfilePage
 *   /discovery               → DiscoveryPage (?source=&mode=&q=&sort=&page=)
 *   /library                 → LibraryPage (?workspace=<id> filters); /library/:paperId → PaperDetailPage
 *   /library/search          → SearchPage (?q=&workspace=): passages by meaning
 *   /reader                  → ReaderIndexPage; /reader/:paperId(?page=N) → ReaderPage
 *   /workspace               → WorkspacesPage; /workspace/:workspaceId → WorkspaceDetailPage
 *   /experiment-lab          → ExperimentsIndexPage (?new=1&workspace= or ?gap=&item=&found= opens the form); /experiment-lab/:experimentId(?run=&view=compare&compare=) → ExperimentPage
 *   /design-system           → DesignSystemPage (development only)
 *   /brand                   → BrandPage (development only)
 *   /instrument              → InstrumentPage (development only): the landing page's 3D object
 *   (and the other modules: see MODULE_ROUTES)
 *   anything else            → NotFoundPage
 */
export const router = createBrowserRouter([
  {
    path: '/',
    lazy: async () => ({ Component: (await import('@/pages/landing/LandingPage')).LandingPage }),
    errorElement: <ErrorPage />,
    hydrateFallbackElement: <LoadingScreen />,
  },
  {
    path: SIGN_IN,
    lazy: async () => ({ Component: (await import('@/features/auth/SignInPage')).SignInPage }),
    errorElement: <ErrorPage />,
    hydrateFallbackElement: <LoadingScreen />,
  },
  {
    path: SIGN_UP,
    lazy: async () => ({ Component: (await import('@/features/auth/SignUpPage')).SignUpPage }),
    errorElement: <ErrorPage />,
    hydrateFallbackElement: <LoadingScreen />,
  },
  {
    // No path of their own: the session check, then the shell around every app page. Loaded
    // on demand, like the landing page, so neither side downloads the other. A route added
    // to these children is protected without doing anything.
    lazy: async () => ({ Component: (await import('@/features/auth/SessionGate')).SessionGate }),
    errorElement: <ErrorPage />,
    hydrateFallbackElement: <LoadingScreen />,
    children: [
      { path: WELCOME, lazy: async () => ({ Component: (await import('@/pages/WelcomePage')).WelcomePage }) },
      {
        lazy: async () => ({ Component: (await import('@/layouts/PageFrame')).PageFrame }),
        children: [
          { path: APP_HOME, lazy: async () => ({ Component: (await import('@/pages/DashboardPage')).DashboardPage }) },
          { path: 'profile', lazy: async () => ({ Component: (await import('@/pages/ProfilePage')).ProfilePage }) },
          // Child paths are relative: "discovery", not "/discovery".
          ...MODULES.map((module): RouteObject => ({
            path: module.path.slice(1),
            children: MODULE_ROUTES[module.id],
            // It runs in the browser alone, so a visitor can try it before signing up.
            handle: module.id === 'visual-lab' ? PUBLIC_PAGE : undefined,
          })),
          ...devRoutes,
          { path: '*', lazy: async () => ({ Component: (await import('@/pages/NotFoundPage')).NotFoundPage }) },
        ],
      },
    ],
  },
])
