// What the command palette finds besides modules: the user's own papers and workspaces.

import { apiRequest } from '@/lib/api-client'

export type Found = { papers: { id: string; title: string; publication_year: number | null }[]; workspaces: { id: string; name: string }[] }

const SHOWN = 5

/** Papers by title, author, abstract or identifier (the Library's search); workspaces by name, among the 100 edited last. */
export async function findRecords(q: string, signal: AbortSignal): Promise<Found> {
  const [papers, workspaces] = await Promise.all([
    apiRequest<{ items: Found['papers'] }>(`/papers?limit=${SHOWN}&q=${encodeURIComponent(q.slice(0, 200))}`, { signal }),
    apiRequest<{ items: Found['workspaces'] }>('/workspaces?limit=100', { signal }),
  ])
  return { papers: papers.items, workspaces: workspaces.items.filter((w) => w.name.toLowerCase().includes(q.toLowerCase())).slice(0, SHOWN) }
}
