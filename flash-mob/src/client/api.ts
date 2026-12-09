import type { Bootstrap } from '../shared/contracts.ts';

export function isLocal() {
  return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
}

export class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function request<T>(path: string, value?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, value === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({})) as { error?: string };
    throw new RequestError(problem.error ?? 'The photo desk is unavailable.', response.status);
  }
  return response.json() as Promise<T>;
}

export function loadDesk() {
  return request<Bootstrap>('bootstrap' + (isLocal() ? location.search : ''));
}

export function readLocal<T>(key: string): T | undefined {
  try {
    const value = localStorage.getItem('flash:1:' + key);
    return value ? JSON.parse(value) as T : undefined;
  } catch { return undefined; }
}

export function writeLocal(key: string, value: unknown) {
  try { localStorage.setItem('flash:1:' + key, JSON.stringify(value)); } catch { /* storage may be disabled */ }
}

export function clearLocal(key: string) {
  try { localStorage.removeItem('flash:1:' + key); } catch { /* storage may be disabled */ }
}

export function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

export function errorMessage(error: unknown) {
  return error instanceof TypeError ? 'The photo desk is offline. Try again when you reconnect.' :
    error instanceof Error ? error.message : 'The photo desk is unavailable.';
}
