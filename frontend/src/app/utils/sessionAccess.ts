"use client";

// Guest credentials stay in this tab, rather than URLs or persistent localStorage.
const credentials = new Map<string, string>();

export function rememberGuest(sessionId: string, token?: string | null) {
  if (!token) return;
  credentials.set(sessionId, token);
  try { sessionStorage.setItem(`tripi-guest:${sessionId}`, token); } catch { /* memory fallback */ }
}

export function guestHeaders(sessionId?: string): Record<string, string> {
  if (!sessionId) return {};
  let token = credentials.get(sessionId);
  try { token ||= sessionStorage.getItem(`tripi-guest:${sessionId}`) || undefined; } catch { /* memory fallback */ }
  return token ? { "X-Guest-Token": token } : {};
}
