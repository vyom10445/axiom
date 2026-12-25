import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * The landing page is a lazy route, so the browser would learn which files it needs only after
 * running React and the router: a wasted round trip on the page where first paint matters most.
 * This writes the built names of those files into index.html, asked for at `/` only.
 */
function preloadLandingPage(): Plugin {
  return {
    name: 'preload-landing-page',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const files = Object.values(bundle ?? {})
        const page = files.find((f) => f.type === 'chunk' && f.moduleIds.some((id) => id.endsWith('/pages/landing/LandingPage.tsx')))
        if (page?.type !== 'chunk') throw new Error('preload-landing-page: the landing page chunk is missing')
        const scripts = [page.fileName, ...page.imports].filter((name) => !html.includes(name))
        const fonts = files.map((f) => f.fileName).filter((name) => /(eb-garamond|atkinson-hyperlegible-next)-latin-wght-normal/.test(name))
        const script = `if (location.pathname === '/') for (const [rel, href] of ${JSON.stringify([...scripts.map((f) => ['modulepreload', `/${f}`]), ...fonts.map((f) => ['preload', `/${f}`])])}) document.head.append(Object.assign(document.createElement('link'), { rel, href, crossOrigin: '' }, rel === 'preload' && { as: 'font', type: 'font/woff2' }))`
        return [{ tag: 'script', children: script, injectTo: 'head' }]
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // tailwindcss(): Tailwind v4's Vite plugin scans our source for class names
  // and generates only the CSS that's actually used.
  plugins: [react(), tailwindcss(), preloadLandingPage()],
  resolve: {
    // "@/components/ui/button" instead of "../../components/ui/button".
    // Keep in sync with "paths" in tsconfig.json / tsconfig.app.json.
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  build: {
    rolldownOptions: {
      output: {
        // Third-party code in its own chunks: it changes far less often than
        // Axiom's code, so browsers keep it cached across our releases.
        codeSplitting: {
          groups: [
            // pdf.js (~400 kB) only for the Reader: a group of its own, so the
            // shared vendor chunk that every page loads doesn't carry it.
            { name: 'pdfjs', test: /node_modules[\\/]pdfjs-dist[\\/]/ },
            // KaTeX only for the Visual Lab's equations; the D3 modules for the Visual Lab
            // and the Research Graph. Two groups, so the graph doesn't load KaTeX.
            { name: 'katex', test: /node_modules[\\/]katex[\\/]/ },
            { name: 'viz', test: /node_modules[\\/](d3-[a-z]+|internmap)[\\/]/ },
            // three.js only for the landing page's instrument, loaded after the page.
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
            { name: 'vendor', test: /node_modules[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    // Fail instead of silently moving to another port: the backend's CORS
    // allow-list names this exact origin (http://localhost:5173).
    strictPort: true,
  },
})
