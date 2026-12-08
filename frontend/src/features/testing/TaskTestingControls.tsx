import ReturnToFixes from './ReturnToFixes'
import { ResultBadge, StartTesting, type SessionDetail } from './TestingSessions'
import { usePage } from './testingRequests'
import './testingWorkflow.css'

export type TaskTestingActions = {
  workspaceId: number
  saving: boolean
  onOpenSession: (id: number) => void
  onMarkDone: () => void
  onReturned: () => void
}

export default function TaskTestingControls({
  taskId, taskPath, projectId, workspaceId, saving, onOpenSession, onMarkDone, onReturned, onUploaded,
}: TaskTestingActions & {
  taskId: number; taskPath: string; projectId: number; onUploaded: () => void
}) {
  const { data, error, loading, reload } = usePage<{ session: SessionDetail | null }>(taskPath + '/testing-context')
  const session = data?.session
  const active = session?.status === 'In Progress'
  const canStart = data && (!session || session.status === 'Blocked')
  const canMarkDone = data && (!session || session.status === 'Passed')
  const showReturn = data && (!session || (session.status === 'Failed' && session.can_return_for_fixes))
  const markDone = <button type="button" className="button button-outline button-small task-testing-done"
    disabled={saving} onClick={onMarkDone}>Mark as done</button>
  const returnTask = <ReturnToFixes taskId={taskId} taskPath={taskPath} sessionId={session?.id}
    failedChecks={session?.results.filter((result) => result.result === 'Failed')}
    dangerTrigger disabled={saving} onReturned={onReturned} onUploaded={onUploaded} />

  return <section className="task-testing-controls" aria-label="Testing">
    <header>
      <h3>Testing</h3>
      {session && <ResultBadge result={active ? 'Active session' : session.status} />}
    </header>
    {loading && <p role="status">Loading testing options…</p>}
    {error && <p role="alert">{error} <button type="button" className="button button-outline button-small" onClick={reload}>Retry</button></p>}
    {data && <>
      {!session && <p>Run a checklist or record a result directly.</p>}
      {active && <p>Complete the active session to record the final result.</p>}
      {session?.status === 'Blocked' && <p>Start a new check when the blocker is resolved.</p>}
      {active && <button type="button" className="button button-primary task-testing-main"
        disabled={saving} onClick={() => onOpenSession(session.id)}>Continue testing</button>}
      {canStart && <StartTesting workspaceId={workspaceId} projectId={projectId} taskId={taskId}
        onStarted={onOpenSession} buttonClassName="task-testing-main" disabled={saving} />}
      {!session ? <div className="task-testing-quick">
        <h4>Quick result</h4>
        <div>{markDone}{returnTask}</div>
      </div> : <>
        {canMarkDone && markDone}
        {showReturn && returnTask}
      </>}
    </>}
  </section>
}
