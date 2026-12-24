import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // tailwindcss(): Tailwind v4's Vite plugin scans our source for class names
  // and generates only the CSS that's actually used.
  plugins: [react(), tailwindcss()],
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
