import { Feedback } from './feedback/Notifications'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { searchMyWorkspace, taskLink, type WorkSearchResult } from '../api/work'

export default function WorkspaceSearch({ workspaceId, icon }: { workspaceId: number | null; icon: ReactNode }) {
  const [value, setValue] = useState('')
  const [active, setActive] = useState(false)
  const [response, setResponse] = useState<{ query: string; results: WorkSearchResult[]; error?: string } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const query = value.trim()

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])

  useEffect(() => {
    if (!workspaceId || !active || !query) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchMyWorkspace(workspaceId, query, localStorage.getItem('access_token') ?? '', controller.signal)
        .then((rows) => { if (!controller.signal.aborted) setResponse({ query, results: rows }) })
        .catch(() => { if (!controller.signal.aborted) setResponse({ query, results: [], error: 'Search is unavailable.' }) })
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [workspaceId, active, query])

  const matching = response?.query === query ? response : null
  return <div className="workspace-search" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActive(false)
  }} onKeyDown={(event) => { if (event.key === 'Escape') setActive(false) }}>
    {icon}
    <input aria-label="Search this workspace" placeholder="Search this workspace..." ref={inputRef}
      value={value} maxLength={120} onFocus={() => setActive(true)}
      onChange={(event) => { setValue(event.currentTarget.value); setActive(true) }} />
    <kbd>⌘ K</kbd>
    {active && query && workspaceId && <div className="workspace-search-results">
      {!matching ? <p role="status">Searching…</p> : matching.error ? <Feedback>{matching.error}</Feedback> :
        matching.results.length ? <ul aria-label="Search results">{matching.results.map((result) => (
          <li key={`${result.project_id}:${result.task_id}`}><Link onClick={() => { setValue(''); setActive(false); setResponse(null) }}
            to={result.task_id !== null ? taskLink(result.task_id, result.project_id) : `/projects/${result.project_id}`}>
            <strong>{result.title}</strong><span>{result.task_id === null ? 'Project' : result.project_name ?? 'Personal task'}</span>
          </Link></li>
        ))}</ul> : <p role="status">No matching projects or tasks.</p>}
    </div>}
  </div>
}
