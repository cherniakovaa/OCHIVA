type FieldIssue = { field: string; message: string }

export class ApiError extends Error {
  constructor(message: string, readonly status?: number, readonly fields: FieldIssue[] = []) {
    super(message)
    this.name = 'ApiError'
  }
}

const requestFailed = 'The request could not be completed. Please try again.'
const networkFailed = 'Could not connect to the server. Check your connection and try again.'
const internalDetails = /traceback|sqlalchemy|psycopg|postgresql|integrityerror|stack trace|password\s*=|bearer\s+|\bSELECT\b.*\bFROM\b|:\/\/[^\s]+@/i

function safeMessage(value: unknown) {
  if (typeof value !== 'string' || value.length > 300 || /[\r\n]/.test(value) || internalDetails.test(value)) return ''
  return value.trim().replace(/^Value error, /, '')
}

export async function fetchApi(input: RequestInfo | URL, init?: RequestInit) {
  try { return await fetch(input, init) }
  catch (reason) {
    if (reason instanceof DOMException && reason.name === 'AbortError') throw reason
    throw new ApiError(networkFailed)
  }
}

export async function readApiError(response: Response) {
  const { status } = response
  if (status === 401) return new ApiError('Your session has expired. Please sign in again.', status)
  if (status === 502 || status === 503) {
    const body = await response.json().catch(() => null) as { detail?: unknown } | null
    const message = safeMessage(body?.detail)
    const mailError = /^(Invitation email|Confirmation email|Verification code|SMTP is not configured)/i.test(message)
    return new ApiError(mailError ? message : 'The service is temporarily unavailable. Please try again.', status)
  }
  if (status >= 500) return new ApiError(requestFailed, status)
  const body: { detail?: unknown } | null = await response.json().catch(() => null)
  const detail = body?.detail
  if (!Array.isArray(detail)) {
    const fallback = status === 403 ? 'You do not have permission to do this.' : requestFailed
    return new ApiError(safeMessage(detail) || fallback, status)
  }
  const fields: FieldIssue[] = []
  for (const issue of detail) {
    if (!Array.isArray(issue?.loc)) continue
    const field = issue.loc.slice(1).reverse().find((part: unknown) => typeof part === 'string')
    if (field) fields.push({ field, message: safeMessage(issue.msg) || 'Check this value and try again.' })
  }
  const message = fields.length ? 'Check the form and try again.' : requestFailed
  return new ApiError(message, status, fields)
}
