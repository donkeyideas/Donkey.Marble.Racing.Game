import AsyncStorage from '@react-native-async-storage/async-storage';

const BASE_URL = __DEV__
  ? 'http://localhost:3002/api/games/marble-racing'
  : 'https://www.donkeyideas.com/api/games/marble-racing';

const TOKEN_KEY = 'dmr-auth-token';

export async function getToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function setToken(token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Silently fail — token storage is best-effort
  }
}

export async function clearToken(): Promise<void> {
  try {
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch {
    // Silently fail
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const FETCH_TIMEOUT_MS = 6000;

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<T> {
  const token = await getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...options,
      headers: { ...headers, ...(options.headers as Record<string, string>) },
      signal: controller.signal,
    });
  } catch (err: any) {
    clearTimeout(timeoutId);
    // Distinguish a real network failure (status 0) from a server error so
    // callers can show "you're offline" vs "server returned 500" correctly.
    if (err?.name === 'AbortError') throw new ApiError('Request timed out', 0);
    throw new ApiError(err?.message || 'Network error', 0);
  }
  clearTimeout(timeoutId);

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body?.error?.message || `API error ${res.status}`, res.status);
  }

  return res.json();
}

export interface SupportTicketSummary {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  status: string;
  createdAt: string;
  resolvedAt: string | null;
  messageCount: number;
  lastMessage: { authorType: 'player' | 'admin'; content: string; createdAt: string } | null;
  hasUnreadAdminReply: boolean;
}

export interface SupportTicketMessage {
  id: string;
  authorName: string;
  authorType: 'player' | 'admin';
  content: string;
  createdAt: string;
}

export interface SupportTicketDetail {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  status: string;
  createdAt: string;
  resolvedAt: string | null;
  resolution: string | null;
  messages: SupportTicketMessage[];
}

export const api = {
  get: <T>(path: string) => apiFetch<T>(path),
  /** `timeoutMs` overrides the 6s default for calls known to be slow. */
  post: <T>(path: string, body: unknown, timeoutMs?: number) =>
    apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body) }, timeoutMs),

  registerPushToken: (token: string, platform: 'ios' | 'android') =>
    apiFetch<{ updated: boolean }>('/push-token', {
      method: 'POST',
      body: JSON.stringify({ token, platform }),
    }),

  clearPushToken: () =>
    apiFetch<{ cleared: boolean }>('/push-token', { method: 'DELETE' }),

  recordAppSession: (data: {
    startedAt: string;
    endedAt: string;
    durationSecs: number;
    platform: 'ios' | 'android' | 'web';
  }) =>
    apiFetch<{ accepted: boolean }>('/session', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  support: {
    listTickets: () =>
      apiFetch<{ tickets: SupportTicketSummary[] }>('/support/tickets'),
    getTicket: (id: string) =>
      apiFetch<{ ticket: SupportTicketDetail }>(`/support/tickets/${id}`),
    createTicket: (data: { subject: string; category: string; message: string }) =>
      apiFetch<{ ticket: { id: string; ticketNumber: string } }>(
        '/support/tickets',
        { method: 'POST', body: JSON.stringify(data) },
      ),
    replyToTicket: (id: string, content: string) =>
      apiFetch<{ message: SupportTicketMessage }>(
        `/support/tickets/${id}`,
        { method: 'POST', body: JSON.stringify({ content }) },
      ),
  },
};
