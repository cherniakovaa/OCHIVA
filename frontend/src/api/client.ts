const apiRoot = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '').replace(/\/api$/, '');
const apiBase = `${apiRoot}/api`;
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('access_token')
  const response = await fetch(`${apiBase}${path}`, {
    cache: 'no-store',
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: string | { msg: string }[] } | null
    const detail = body?.detail
    const message = Array.isArray(detail) ? detail.map(({ msg }) => msg).join(' ') : detail
    throw new Error(message || `Request failed (${response.status})`)
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>
}
