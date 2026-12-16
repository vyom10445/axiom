import { RouterProvider } from 'react-router'
import { router } from './router'

/** Root component: hands control of the page to the router. */
export function App() {
  return <RouterProvider router={router} />
}
