// The rules for a list of research interests. No imports: tested by interests.test.ts.
// The API has the same limits and the last word (backend/app/schemas/auth.py).

export const MAX_INTERESTS = 10
export const MAX_INTEREST_LENGTH = 80

/** Offered as one-click answers; anything else can be typed. */
export const SUGGESTED_INTERESTS = ['Large language models', 'Computer vision', 'Reinforcement learning', 'Graph neural networks', 'Optimization', 'Interpretability']

/** The list with what was typed added: commas separate, repeats (in any case) and blanks are dropped. */
export function addInterests(list: readonly string[], text: string): string[] {
  const next = [...list]
  for (const part of text.split(',')) {
    const interest = part.trim().replace(/\s+/g, ' ').slice(0, MAX_INTEREST_LENGTH).trim()
    if (!interest || next.length >= MAX_INTERESTS) continue
    if (!next.some((i) => i.toLowerCase() === interest.toLowerCase())) next.push(interest)
  }
  return next
}
