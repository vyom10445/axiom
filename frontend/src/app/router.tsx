import { createBrowserRouter } from 'react-router'
import { AppLayout } from '../layouts/AppLayout'
import { DashboardPage } from '../pages/DashboardPage'
import { ErrorPage } from '../pages/ErrorPage'
import { ModulePage } from '../pages/ModulePage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { MODULES } from './modules'

/**
 * The route table. Every page renders inside AppLayout (via <Outlet />):
 *
 *   /                  → DashboardPage
 *   /discovery … /workspace  → ModulePage (one route per entry in MODULES)
 *   anything else      → NotFoundPage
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
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
