import { createBrowserRouter, type RouteObject } from 'react-router'
import { AppLayout } from '@/layouts/AppLayout'
import { DashboardPage } from '@/pages/DashboardPage'
import { ErrorPage } from '@/pages/ErrorPage'
import { ModulePage } from '@/pages/ModulePage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { MODULES } from './modules'

// Development-only routes. In a production build `import.meta.env.DEV` is the
// constant `false`, so Vite drops this array and the lazily imported page entirely.
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: 'design-system',
        lazy: async () => ({ Component: (await import('@/pages/DesignSystemPage')).DesignSystemPage }),
      },
    ]
  : []

/**
 * The route table. Every page renders inside AppLayout (via <Outlet />):
 *
 *   /                        → DashboardPage
 *   /discovery … /workspace  → ModulePage (one route per entry in MODULES)
 *   /design-system           → DesignSystemPage (development only)
 *   anything else            → NotFoundPage
 */
export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <DashboardPage /> },
      ...MODULES.map((module) => ({
        path: module.path.slice(1), // child paths are relative: "discovery", not "/discovery"
        element: <ModulePage module={module} />,
      })),
      ...devRoutes,
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
