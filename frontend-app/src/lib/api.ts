export interface AuthUser {
  id: string;
  name: string;
  nickname?: string;
  email?: string;
  avatar?: string;
  role?: string;
  isGuest?: boolean;
  emailVerified?: boolean;
  onboardingCompleted?: boolean;
  stats?: {
    gamesPlayed?: number;
    wins?: number;
    podiums?: number;
    accuracy?: number;
    bestStreak?: number;
    totalScore?: number;
    hostedCount?: number;
  };
}

let sessionBearer = "";
export function setSessionBearer(tok: string) {
  sessionBearer = tok || "";
  try {
    if (sessionBearer) sessionStorage.setItem("qa_bearer", sessionBearer);
    else sessionStorage.removeItem("qa_bearer");
  } catch {
    /* ignore */
  }
}
export function getSessionBearer(): string {
  if (sessionBearer) return sessionBearer;
  try {
    sessionBearer = sessionStorage.getItem("qa_bearer") || "";
  } catch {
    sessionBearer = "";
  }
  return sessionBearer;
}

export async function apiFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const tok = getSessionBearer();
  if (tok && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${tok}`);
  }
  const res = await fetch(url, {
    credentials: "include",
    ...options,
    headers,
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = { ok: res.ok };
  }
  if (typeof data.sessionToken === "string" && data.sessionToken) {
    setSessionBearer(data.sessionToken);
  }
  return { ok: res.ok && data.ok !== false, status: res.status, data: data as T };
}
