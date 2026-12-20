import { fetchApi, readApiError } from './errors'

const apiRoot = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '').replace(/\/api$/, '');
const apiBase = `${apiRoot}/api`;

export function apiWebSocketUrl(path: string): string {
  const url = new URL(`${apiBase}${path}`, window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('access_token')
  const response = await fetchApi(`${apiBase}${path}`, {
    cache: 'no-store',
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  })
  if (!response.ok) throw await readApiError(response)
  return response.status === 204 ? undefined as T : response.json() as Promise<T>
}
