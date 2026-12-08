import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api } from '../../api/client'
import { TaskPriorityBadge, formatTaskDate, type ProjectTask } from '../../components/ProjectTaskBoard'
import ReturnToFixes from './ReturnToFixes'
import { errorMessage, usePage } from './testingRequests'
import './testingWorkflow.css'

const PAGE_SIZE = 25
const resultOptions = [
  { value: 'Passed', label: 'Passed', icon: '✓' },
  { value: 'Failed', label: 'Failed', icon: '×' },
  { value: 'Blocked', label: 'Blocked', icon: '⊘' },
  { value: 'Not applicable', label: 'N/A', icon: '⊖' },
] as const
const untestedOption = { value: 'Not tested', label: 'Not tested', icon: '○' } as const
type Outcome = typeof resultOptions[number]['value'] | typeof untestedOption.value
type Result = {
  id: number
  item_position: number
  item_text: string
  result: Outcome
  expected_result: string | null
  actual_result: string | null
  comment: string | null
}
type Session = {
  id: number
  task_id: number
  task_title: string
  task_status: string
  project_id: number
  project_name: string
  platform: string | null
  status: string
  started_at: string
  completed_at: string | null
}
export type SessionDetail = Session & {
  results: Result[]
  checklist_name: string
  task_priority: ProjectTask['priority']
  tester_name: string
  can_return_for_fixes: boolean
}

export function ResultBadge({ result }: { result: string }) {
  return <span className="testing-result-badge" data-result={result}>{result}</span>
}

function PageControls({ offset, total, onChange }: { offset: number; total: number; onChange: (offset: number) => void }) {
  if (total <= PAGE_SIZE && offset === 0) return null
  return <div className="dialog-actions">
    <button type="button" className="button button-outline button-small" disabled={offset === 0}
      onClick={() => onChange(Math.max(0, offset - PAGE_SIZE))}>Previous</button>
    <button type="button" className="button button-outline button-small" disabled={offset + PAGE_SIZE >= total}
      onClick={() => onChange(offset + PAGE_SIZE)}>Next</button>
  </div>
}

export function StartTesting({ workspaceId, projectId, taskId, onStarted, buttonClassName = '', disabled }: {
  workspaceId: number; projectId: number; taskId: number; onStarted: (sessionId: number) => void
  buttonClassName?: string; disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  if (!open) return <button type="button" className={`button button-primary ${buttonClassName || 'button-small'}`}
    disabled={disabled} onClick={() => setOpen(true)}>
    Start testing
  </button>
  return <SessionStarter workspaceId={workspaceId} projectId={projectId} taskId={taskId}
    onStarted={onStarted} onCancel={() => setOpen(false)} />
}

function SessionStarter({ workspaceId, projectId, taskId, onStarted, onCancel }: {
  workspaceId: number; projectId: number; taskId: number; onStarted: (sessionId: number) => void; onCancel: () => void
}) {
  const [offset, setOffset] = useState(0)
  const [checklistId, setChecklistId] = useState('')
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const { data, error, loading, reload } = usePage<{ checklists: { id: number; name: string }[]; total: number }>(
    `/me/tester-checklists?workspace_id=${workspaceId}&compatible_project_id=${projectId}&offset=${offset}`,
  )

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !checklistId) return
    setSaving(true)
    setSubmitError('')
    try {
      const session = await api<SessionDetail>(`/tasks/${taskId}/testing-sessions`, {
        method: 'POST', body: JSON.stringify({ checklist_id: Number(checklistId) }),
      })
      onStarted(session.id)
    } catch (failure) {
      setSubmitError(errorMessage(failure))
    } finally {
      setSaving(false)
    }
  }

  return <form className="task-testing-form" onSubmit={(event) => void start(event)}>
    <h3>Start testing with a checklist</h3>
    {loading && <p role="status">Loading checklists…</p>}
    {error && <p role="alert">{error} <button type="button" className="button button-outline button-small" onClick={reload}>Retry</button></p>}
    {data && (data.total > 0
      ? <label>Checklist <select required disabled={saving} value={checklistId} onChange={(event) => setChecklistId(event.target.value)}>
        <option value="">Select a checklist</option>
        {data.checklists.map((checklist) => <option key={checklist.id} value={checklist.id}>{checklist.name}</option>)}
      </select></label>
      : <p>Create a checklist in My Checklists to start a structured test.</p>)}
    {data && <PageControls offset={offset} total={data.total} onChange={(value) => { setOffset(value); setChecklistId('') }} />}
    {submitError && <p role="alert" className="project-error">{submitError}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-outline" disabled={saving} onClick={onCancel}>Cancel</button>
      <button type="submit" className="button button-primary" disabled={saving || !checklistId}>{saving ? 'Starting…' : 'Start testing'}</button>
    </div>
  </form>
}

function ResultEditor({ result, total, sessionId, readOnly, onSaved }: {
  result: Result; total: number; sessionId: number; readOnly: boolean; onSaved: (result: Result) => void
}) {
  const [selectedOutcome, setSelectedOutcome] = useState<Outcome>(result.result)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || readOnly || selectedOutcome === result.result) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      onSaved(await api<Result>(`/testing-sessions/${sessionId}/results/${result.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ result: selectedOutcome }),
      }))
      setNotice('Result saved.')
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSaving(false)
    }
  }

  if (readOnly) return <div className="testing-result-form">
    <h3>{result.item_text}</h3>
    <ResultBadge result={result.result} />
    <dl className="testing-checklist-facts">
      {result.expected_result && <div><dt>Expected result</dt><dd className="task-testing-reason">{result.expected_result}</dd></div>}
      {result.actual_result && <div><dt>Actual result</dt><dd className="task-testing-reason">{result.actual_result}</dd></div>}
      {result.comment && <div><dt>Comment</dt><dd className="task-testing-reason">{result.comment}</dd></div>}
    </dl>
  </div>

  return <form className="testing-result-form" onSubmit={(event) => void save(event)}>
    <div className="testing-result-heading">
      <div className="testing-result-position">
        <span>Check {String(result.item_position).padStart(2, '0')} / {String(total).padStart(2, '0')}</span>
        <ResultBadge result={result.result} />
      </div>
      <h3>{result.item_text}</h3>
    </div>
    <fieldset className="testing-result-options" disabled={saving}>
      <legend>Result</legend>
      {(result.result === 'Not tested' ? resultOptions : [...resultOptions, untestedOption]).map(({ value, label, icon }) =>
        <label key={value} className="testing-result-option" data-result={value}>
          <input type="radio" name="result" value={value} checked={selectedOutcome === value}
            aria-label={value} onChange={() => { setSelectedOutcome(value); setError(''); setNotice('') }} />
          <span><span aria-hidden="true">{icon}</span>{label}</span>
        </label>)}
    </fieldset>
    {error && <p role="alert" className="project-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <button type="submit" className="button button-primary" disabled={saving || selectedOutcome === result.result}>
      {saving ? 'Saving…' : 'Save result'}
    </button>
  </form>
}

function SessionView({ session, onBack, onCompleted }: {
  session: SessionDetail; onBack: () => void; onCompleted: (id: number) => void
}) {
  const [results, setResults] = useState(session.results)
  const [selectedId, setSelectedId] = useState(results[0]?.id)
  const [completing, setCompleting] = useState(false)
  const [error, setError] = useState('')
  const selected = results.find((result) => result.id === selectedId)
  const active = session.status === 'In Progress'
  const recorded = results.filter((result) => result.result !== 'Not tested').length
  const taskPath = `/projects/${session.project_id}/tasks/${session.task_id}`

  async function complete() {
    setCompleting(true)
    setError('')
    try {
      await api<SessionDetail>(`/testing-sessions/${session.id}/complete`, { method: 'POST' })
      onCompleted(session.id)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setCompleting(false)
    }
  }

  return <section className="testing-checklist-screen testing-session-screen">
    <header className="testing-checklist-screen-heading">
      <button type="button" className="icon-button" aria-label="Back to testing sessions" onClick={onBack} disabled={completing}>←</button>
      <div className="testing-session-title">
        <h2>{active ? 'Testing Session' : 'Test Result'}</h2>
        <p>{session.project_name} / {session.task_title}</p>
      </div>
      <Link to={`/projects/${session.project_id}?task=${session.task_id}`} className="button button-outline button-small">Open task</Link>
    </header>
    <div className="testing-session-layout">
      <section className="panel testing-checklist-section testing-session-checklist">
        <h3>{session.checklist_name}</h3>
        <div className="testing-session-badges">
          {session.platform && <span className="testing-queue-status">{session.platform}</span>}
          <TaskPriorityBadge priority={session.task_priority} />
          <ResultBadge result={session.status} />
        </div>
        <p className="testing-session-date">Started <time dateTime={session.started_at}>{formatTaskDate(session.started_at)}</time></p>
        <div className="testing-session-progress">
          <span>{recorded} of {results.length} checks recorded</span>
          <progress aria-label="Checklist progress" max={Math.max(1, results.length)} value={recorded} />
        </div>
        <ol className="testing-session-results">
          {results.map((result) => <li key={result.id}>
            <button type="button" aria-pressed={selectedId === result.id} onClick={() => setSelectedId(result.id)}>
              <span className="testing-session-item-number">{String(result.item_position).padStart(2, '0')}</span>
              <span>{result.item_text}</span><ResultBadge result={result.result} />
            </button>
          </li>)}
        </ol>
        {error && <p role="alert" className="project-error">{error}</p>}
        {active && <div className="testing-session-actions">
          {session.can_return_for_fixes && <ReturnToFixes taskId={session.task_id} taskPath={taskPath} sessionId={session.id}
            failedChecks={results.filter((result) => result.result === 'Failed')}
            onReturned={() => onCompleted(session.id)} />}
          <button type="button"
            className={`button button-small ${results.some((result) => result.result === 'Failed') ? 'button-outline' : 'button-primary'}`}
            disabled={!results.length || recorded !== results.length || completing}
            onClick={() => void complete()}>{completing ? 'Completing…' : 'Complete testing session'}</button>
        </div>}
      </section>
      {selected && <section className="panel testing-checklist-section testing-session-details">
        <h3>Check details</h3>
        <ResultEditor key={selected.id} result={selected} total={results.length} sessionId={session.id} readOnly={!active}
          onSaved={(updated) => setResults((current) => current.map((result) => result.id === updated.id ? updated : result))} />
      </section>}
    </div>
  </section>
}

function SessionLoader({ id, onBack, onCompleted }: { id: number; onBack: () => void; onCompleted: (id: number) => void }) {
  const { data, error, loading, reload } = usePage<SessionDetail>(`/testing-sessions/${id}`)
  return data ? <SessionView key={data.id} session={data} onBack={onBack} onCompleted={onCompleted} />
    : <section className="panel testing-hub-panel">
      {loading && <p role="status">Loading testing session…</p>}
      {error && <p role="alert">{error} <button type="button" className="button button-outline button-small" onClick={reload}>Retry</button></p>}
      <button type="button" className="button button-outline button-small" onClick={onBack}>Back to sessions</button>
    </section>
}

export default function TestingSessions({ workspaceId, sessionId, onSelect, onCompleted }: {
  workspaceId: number; sessionId?: number; onSelect: (id?: number) => void; onCompleted: (id: number) => void
}) {
  const [offset, setOffset] = useState(0)
  const { data, error, loading, reload } = usePage<{ sessions: Session[]; total: number }>(
    `/me/testing-sessions?workspace_id=${workspaceId}&active=true&offset=${offset}`,
  )
  if (sessionId != null) return <SessionLoader key={sessionId} id={sessionId} onBack={() => onSelect()} onCompleted={onCompleted} />
  return <section className="panel testing-hub-panel">
    <h2>Active Testing</h2>
    {loading && <p role="status">Loading sessions…</p>}
    {error && <p role="alert">{error} <button type="button" className="button button-outline button-small" onClick={reload}>Retry</button></p>}
    {data && <>
      {data.sessions.length === 0 && <p>No active testing sessions.</p>}
      <ol className="testing-session-results">
        {data.sessions.map((session) => <li key={session.id}>
          <button type="button" onClick={() => onSelect(session.id)}>
            <span><strong>{session.task_title}</strong> · {session.project_name}</span>
            <span>Continue</span>
          </button>
        </li>)}
      </ol>
      <PageControls offset={offset} total={data.total} onChange={setOffset} />
    </>}
  </section>
}
