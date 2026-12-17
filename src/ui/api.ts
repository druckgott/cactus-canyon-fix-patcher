import { useEffect, useState } from 'react';
import { TOKEN_HASH, TOKEN_HEADER, type ErrorCode, type StateView } from '../server/api.ts';

// The key of this start: behind # when the page opens, kept for this tab (a reload has no # any more).
function readToken(): string {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get(TOKEN_HASH);
  try {
    if (fromHash) sessionStorage.setItem(TOKEN_HASH, fromHash);
    else return sessionStorage.getItem(TOKEN_HASH) ?? '';
  } catch {
    // no storage: only this load has the key
  }
  if (fromHash) history.replaceState(null, '', location.pathname);
  return fromHash ?? '';
}
const token = readToken();

export class ApiError extends Error {
  code: ErrorCode;
  constructor(message: string, code: ErrorCode) {
    super(message);
    this.code = code;
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: { [TOKEN_HEADER]: token, 'Content-Type': 'application/json' } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: ErrorCode };
  if (!res.ok) throw new ApiError(data.error ?? res.statusText, data.code ?? 'failed');
  return data;
}
export const get = <T>(path: string) => call<T>(path);
export const post = <T = unknown>(path: string, body: unknown = {}) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

// Live state over one Server-Sent Events connection.
export function useServer(): { state?: StateView; connected: boolean } {
  const [state, setState] = useState<StateView>();
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const es = new EventSource(`/api/events?${TOKEN_HASH}=${encodeURIComponent(token)}`);
    es.addEventListener('state', (e) => setState(JSON.parse((e as MessageEvent<string>).data) as StateView));
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, []);
  return { state, connected };
}
