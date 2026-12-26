const KEY = 'axiom-invite'

/**
 * The invite code from the link someone was sent (`/?invite=` or `/signup?invite=`). It's kept in
 * the browser until they have an account, because people look around before they sign up. The
 * code isn't a secret from them, and the API is what checks it.
 */
export function inviteCode(fromLink: string | null): string {
  try {
    if (fromLink) localStorage.setItem(KEY, fromLink)
    return fromLink ?? localStorage.getItem(KEY) ?? ''
  } catch {
    return fromLink ?? '' // storage is blocked: the code can still be typed
  }
}

export function forgetInviteCode(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Storage is blocked, so nothing was kept.
  }
}
