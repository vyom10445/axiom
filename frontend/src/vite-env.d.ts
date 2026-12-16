/// <reference types="vite/client" />

// Types for our environment variables. Vite exposes only variables prefixed
// with VITE_ to browser code, and every one of them ends up in the public
// JavaScript bundle, so never put a secret here.
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
