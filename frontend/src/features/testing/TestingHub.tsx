import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api } from '../../api/client'
import { workspacePositionLabel, type ApiWorkspaceMember } from '../../api/users'
import { getMemberDisplayName } from '../../components/memberProfile'
import WorkspacePageHeading from '../../components/WorkspacePageHeading'
import ProjectTaskPreview from '../../components/ProjectTaskPreview'
import { assignedTaskTransition } from '../../components/taskWorkflow'
import { TaskPriorityBadge, formatTaskDate, taskPriorities, taskStatuses, type ProjectTask } from '../../components/ProjectTaskBoard'
import TestingSessions, { StartTesting } from './TestingSessions'
import TestHistory from './TestHistory'
import { errorMessage, usePage } from './testingRequests'
import './testingHub.css'

type TestingProject = { id: number; name: string }
export type TestingContext = { can_use_testing_hub: boolean; projects: TestingProject[] }
type Props = { workspaceId: number; workspaceName: string; userId: number; projects: TestingProject[] }
type PreviewMember = { user_id: number; username: string; role: string; is_project_head: boolean }
type QueueTask = {
  id: number
  title: string
  project_id: number
  project_name: string
  status: typeof taskStatuses[number]
  priority: typeof taskPriorities[number]
  due_date: string | null
  active_session_id: number | null
  checks_total: number | null
  checks_completed: number | null
}
type Checklist = {
  id: number
  project_id: number | null
  name: string
  description: string | null
  platform: string | null
  checklist_type: string
  content_markdown: string
  is_archived: boolean
  updated_at: string
}
const PAGE_SIZE = 25
const itemPattern = /^\s*[-*+]\s+\[([ xX])\][ \t]+(.+)$/
const editableItemPattern = /^(\s*[-*+]\s+\[[ xX]\][ \t]*)(.*)$/
const checklistTypes = ['Functional', 'Regression', 'UI', 'Smoke']
const checklistPlatforms = ['Web', 'Android', 'iOS', 'Desktop']

function checklistItemCount(markdown: string) {
  return markdown.split(/\r?\n/).filter((line) => itemPattern.exec(line)?.[2].trim()).length
}

function ChecklistScreenHeading({ title, onBack, children, disabled }: {
  title: string; onBack: () => void; children?: ReactNode; disabled?: boolean
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  return <header className="testing-checklist-screen-heading">
    <button type="button" className="icon-button" aria-label="Back to My Checklists" onClick={onBack} disabled={disabled}>←</button>
    <h2 ref={heading} tabIndex={-1}>{title}</h2>
    {children && <div className="testing-checklist-card-actions">{children}</div>}
  </header>
}

function ChecklistTags({ platform, type, project }: { platform?: string | null; type?: string | null; project?: string }) {
  return <div className="testing-checklist-tags">
    {[platform, type, project ?? 'Personal'].map((value, index) => value && <span className="testing-queue-status" key={index}>{value}</span>)}
  </div>
}

function Pagination({ offset, total, onChange }: { offset: number; total: number; onChange: (offset: number) => void }) {
  if (total <= PAGE_SIZE && offset === 0) return null
  return <div className="dialog-actions">
    <button className="button button-outline" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - PAGE_SIZE))}>Previous</button>
    <button className="button button-outline" disabled={offset + PAGE_SIZE >= total} onClick={() => onChange(offset + PAGE_SIZE)}>Next</button>
  </div>
}

function QueueTaskPreview({ task, workspaceId, userId, onClose, onUpdated, onSessionOpened }: {
  task: QueueTask; workspaceId: number; userId: number; onClose: () => void; onUpdated: () => void
  onSessionOpened: (id: number) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [detail, setDetail] = useState<ProjectTask>()
  const [members, setMembers] = useState<PreviewMember[]>([])
  const [profiles, setProfiles] = useState<ApiWorkspaceMember[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const taskPath = `/projects/${task.project_id}/tasks/${task.id}`

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { if (element?.open) element.close() }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    Promise.all([
      api<ProjectTask>(taskPath, options),
      api<PreviewMember[]>(`/projects/${task.project_id}/members`, options),
      api<ApiWorkspaceMember[]>(`/workspaces/${workspaceId}/members`, options),
    ]).then(([nextTask, nextMembers, nextProfiles]) => {
      if (controller.signal.aborted) return
      setDetail(nextTask)
      setMembers(nextMembers)
      setProfiles(nextProfiles)
    }).catch((requestError: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(requestError))
    })
    return () => controller.abort()
  }, [taskPath, task.project_id, workspaceId])

  const workspaceProfiles = new Map(profiles.map((profile) => [profile.user_id, profile]))
  const people = new Map(members.map((member) => {
    const profile = workspaceProfiles.get(member.user_id)
    return [member.user_id, {
      name: getMemberDisplayName(profile ?? member),
      position: profile ? workspacePositionLabel(profile) : undefined,
      avatarUrl: profile?.avatar_url,
      cacheKey: `${member.user_id}:${profile?.updated_at}`,
    }] as const
  }))
  const member = members.find((item) => item.user_id === userId)
  const projectRole = member?.role.toLowerCase()
  const canManageProject = Boolean(member && (
    member.is_project_head || projectRole === 'pm' || workspaceProfiles.get(userId)?.role === 'Admin'
  ))
  const nextStatus = detail && !canManageProject ? assignedTaskTransition(detail, userId, projectRole) : undefined
  const canTest = detail?.status === 'In Testing' && detail.tester_id === userId && projectRole === 'tester'

  async function moveTask(status: ProjectTask['status']) {
    setSaving(true)
    setError('')
    try {
      setDetail(await api<ProjectTask>(taskPath, { method: 'PATCH', body: JSON.stringify({ status }) }))
      onUpdated()
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  return <dialog ref={dialog} className="project-dialog project-member-dialog project-task-dialog"
    aria-labelledby="testing-queue-preview-title"
    onCancel={(event) => { if (saving) event.preventDefault() }}
    onClose={(event) => { if (!event.currentTarget.open) onClose() }}>
    <header className="task-preview-heading"><h2 id="testing-queue-preview-title">{detail?.title ?? task.title}</h2></header>
    {!detail && !error && <p role="status">Loading task…</p>}
    {error && <p className="project-error" role="alert">{error}</p>}
    {detail && <ProjectTaskPreview task={detail} projectId={task.project_id} assignees={people}
      currentUserId={userId} canManageProject={canManageProject} canReturnForFixes={canTest}
      onReturned={() => { setDetail({ ...detail, status: 'Needs Fixes' }); onUpdated() }} />}
    {canTest && <div className="testing-session-footer">
      {task.active_session_id
        ? <button type="button" className="button button-outline" onClick={() => onSessionOpened(task.active_session_id!)}>Continue testing</button>
        : <StartTesting workspaceId={workspaceId} projectId={task.project_id} taskId={task.id} onStarted={onSessionOpened} />}
    </div>}
    <div className="dialog-actions">
      {nextStatus && <button type="button" className="button button-primary" disabled={saving} onClick={() => void moveTask(nextStatus)}>
        {nextStatus === 'In Testing' ? 'Submit for testing' : nextStatus === 'Done' ? 'Mark as done' : 'Start work'}
      </button>}
      <button type="button" className="button button-outline" disabled={saving} onClick={() => dialog.current?.close()}>Close</button>
    </div>
  </dialog>
}

function TestingQueue({ workspaceId, userId, projects, onSessionOpened }: Pick<Props, 'workspaceId' | 'userId' | 'projects'> & {
  onSessionOpened: (id: number) => void
}) {
  const [filters, setFilters] = useState({ project_id: '', status: '', priority: '', search: '' })
  const [offset, setOffset] = useState(0)
  const [selectedTask, setSelectedTask] = useState<QueueTask | null>(null)
  const params = new URLSearchParams({ workspace_id: String(workspaceId), offset: String(offset) })
  Object.entries(filters).forEach(([name, value]) => { if (value) params.set(name, value) })
  const { data, error, loading, reload } = usePage<{ tasks: QueueTask[]; total: number }>(`/me/testing?${params}`)

  function filter(name: keyof typeof filters, value: string) {
    setOffset(0)
    setFilters((current) => ({ ...current, [name]: value }))
  }

  return <section className="panel testing-hub-panel testing-queue" aria-labelledby="testing-queue-title">
    <div className="testing-queue-heading">
      <h2 id="testing-queue-title">Testing Queue</h2>
      {data && <span>{data.total} {data.total === 1 ? 'assignment' : 'assignments'}</span>}
    </div>
    <div className="testing-hub-filters testing-queue-filters">
      <label>Search <input type="search" placeholder="Search tasks" value={filters.search} maxLength={120} onChange={(event) => filter('search', event.target.value)} /></label>
      <label>Project <select value={filters.project_id} onChange={(event) => filter('project_id', event.target.value)}>
        <option value="">All projects</option>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select></label>
      <label>Status <select value={filters.status} onChange={(event) => filter('status', event.target.value)}>
        <option value="">All statuses</option>
        {taskStatuses.map((status) => <option key={status}>{status}</option>)}
      </select></label>
      <label>Priority <select value={filters.priority} onChange={(event) => filter('priority', event.target.value)}>
        <option value="">All priorities</option>
        {taskPriorities.map((priority) => <option key={priority}>{priority}</option>)}
      </select></label>
    </div>
    {loading && <p role="status">Loading assignments…</p>}
    {error && <p role="alert">{error} <button className="button button-outline" onClick={reload}>Retry</button></p>}
    {data && <>
      {data.tasks.length === 0 && <p>No assignments match these filters.</p>}
      {data.tasks.length > 0 && <>
        <div className="testing-queue-columns" aria-hidden="true">
          <span>Task</span><span>Status</span><span>Priority</span><span>Deadline</span><span />
        </div>
        <ul className="testing-queue-list">
          {data.tasks.map((task) => <li key={task.id}>
            <button type="button" className="testing-queue-row" aria-haspopup="dialog" onClick={() => setSelectedTask(task)}>
              <span className="testing-queue-task"><strong>{task.title}</strong><span className="testing-queue-project">{task.project_name}
                {task.checks_total != null && <> · {task.checks_completed}/{task.checks_total} checks recorded</>}
              </span></span>
              <span className="testing-queue-status" data-status={task.status}>{task.status}</span>
              <TaskPriorityBadge priority={task.priority} />
              {task.due_date ? <time dateTime={task.due_date}>{formatTaskDate(task.due_date)}</time> : <span className="testing-queue-project">No deadline</span>}
              <span className="button button-outline button-small testing-queue-open">Open task</span>
            </button>
          </li>)}
        </ul>
      </>}
      <Pagination offset={offset} total={data.total} onChange={setOffset} />
    </>}
    {selectedTask && <QueueTaskPreview task={selectedTask} workspaceId={workspaceId} userId={userId}
      onClose={() => setSelectedTask(null)} onUpdated={reload} onSessionOpened={onSessionOpened} />}
  </section>
}

function ChecklistPreview({ markdown }: { markdown: string }) {
  const lines = markdown.split(/\r?\n/).filter((line) => {
    const item = editableItemPattern.exec(line)
    return item ? Boolean(item[2].trim()) : Boolean(line.trim())
  })
  return <div className="testing-hub-preview">
    {lines.length ? lines.map((line, index) => {
      const item = itemPattern.exec(line)
      return item
        ? <p key={index}><input type="checkbox" checked={item[1].toLowerCase() === 'x'} disabled aria-label={item[2]} /> {item[2]}</p>
        : line.trim() && <p key={index}>{line}</p>
    }) : <p>Add checklist items to see a preview.</p>}
  </div>
}

function ChecklistEditor({ checklist, projects, workspaceId, onSaved, onCancel }: {
  checklist: Checklist | null; projects: TestingProject[]; workspaceId: number; onSaved: () => void; onCancel: () => void
}) {
  const [markdown, setMarkdown] = useState(checklist?.content_markdown ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [mode, setMode] = useState<'list' | 'markdown'>('list')
  const [name, setName] = useState(checklist?.name ?? '')
  const [type, setType] = useState(checklist?.checklist_type ?? '')
  const [platform, setPlatform] = useState(checklist?.platform ?? '')
  const [description, setDescription] = useState(checklist?.description ?? '')
  const [projectId, setProjectId] = useState(String(checklist?.project_id ?? ''))
  const lines = markdown.split(/\r?\n/)
  const entries = lines.flatMap((line, index) => {
    const item = editableItemPattern.exec(line)
    return item ? [{ index, text: item[2] }] : []
  })

  function updateItem(index: number, value?: string) {
    setMarkdown((current) => current.split(/\r?\n/).flatMap((line, position) => {
      if (position !== index) return [line]
      return value === undefined ? [] : [`${editableItemPattern.exec(line)?.[1].trimEnd() ?? '- [ ]'} ${value}`]
    }).join('\n'))
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    try {
      await api<Checklist>(checklist ? `/tester-checklists/${checklist.id}` : '/me/tester-checklists', {
        method: checklist ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...(!checklist && { workspace_id: workspaceId }),
          project_id: Number(fields.get('project_id')) || null,
          name: String(fields.get('name')).trim(),
          checklist_type: String(fields.get('checklist_type')).trim(),
          platform: String(fields.get('platform')).trim() || null,
          description: String(fields.get('description')).trim() || null,
          content_markdown: lines.filter((line) => {
            const item = editableItemPattern.exec(line)
            return !item || Boolean(item[2].trim())
          }).join('\n'),
        }),
      })
      onSaved()
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  return <form className="testing-checklist-screen" onSubmit={save}>
    <ChecklistScreenHeading title={checklist ? 'Edit checklist' : 'Create checklist'} onBack={onCancel} disabled={saving} />
    <div className="testing-checklist-editor-grid">
      <section className="panel testing-checklist-section">
        <h3>Checklist details</h3>
        <label>Name <input name="name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Project <select name="project_id" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
          <option value="">Any project</option>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select></label>
        <label>Platform <input name="platform" list="checklist-platforms" maxLength={60} value={platform} onChange={(event) => setPlatform(event.target.value)} /></label>
        <datalist id="checklist-platforms">{checklistPlatforms.map((value) => <option key={value} value={value} />)}</datalist>
        <label>Type <input name="checklist_type" list="checklist-types" required maxLength={60} value={type} onChange={(event) => setType(event.target.value)} /></label>
        <datalist id="checklist-types">{checklistTypes.map((value) => <option key={value} value={value} />)}</datalist>
        <label>Description <textarea name="description" rows={3} maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      </section>
      <section className="panel testing-checklist-section">
        <div className="testing-checklists-heading">
          <h3>Checklist items ({checklistItemCount(markdown)})</h3>
          <div className="testing-checklist-card-actions">
            {(['list', 'markdown'] as const).map((value) => <button key={value} type="button"
              className={`button button-small ${mode === value ? 'button-primary' : 'button-outline'}`}
              aria-pressed={mode === value} onClick={() => setMode(value)}>{value === 'list' ? 'List' : 'Markdown'}</button>)}
          </div>
        </div>
        {mode === 'markdown' ? <label>Markdown <textarea value={markdown}
          onChange={(event) => setMarkdown(event.target.value)} maxLength={20000} placeholder="- [ ] Check login" rows={9} /></label>
          : <>
            <ol className="testing-checklist-item-editor">
              {entries.map(({ index, text }, position) => <li key={index}>
                <input aria-label={`Checklist item ${position + 1}`} value={text} placeholder="Describe the check"
                  maxLength={20000} onChange={(event) => updateItem(index, event.target.value)} />
                <button type="button" className="icon-button" aria-label={`Remove item ${position + 1}`} onClick={() => updateItem(index)}>×</button>
              </li>)}
            </ol>
            <button type="button" className="button button-outline button-small" onClick={() => {
              setMarkdown((current) => `${current ? `${current}\n` : ''}- [ ] `)
            }}>+ Add item</button>
          </>}
      </section>
      <section className="panel testing-checklist-section">
        <h3>Preview</h3>
        {name.trim() && <strong>{name}</strong>}
        <ChecklistTags platform={platform} type={type} project={projects.find((project) => String(project.id) === projectId)?.name} />
        {description.trim() && <p className="testing-checklist-description">{description}</p>}
        <ChecklistPreview markdown={markdown} />
      </section>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-outline" onClick={onCancel} disabled={saving}>Cancel</button>
      <button type="submit" className="button button-primary" disabled={saving || !checklistItemCount(markdown)}>{saving ? 'Saving…' : 'Save checklist'}</button>
    </div>
  </form>
}

function MyChecklists({ workspaceId, projects }: Pick<Props, 'workspaceId' | 'projects'>) {
  const [archived, setArchived] = useState(false)
  const [offset, setOffset] = useState(0)
  const [editor, setEditor] = useState<Checklist | null | undefined>()
  const [viewing, setViewing] = useState<Checklist>()
  const [archiveError, setArchiveError] = useState('')
  const [archiving, setArchiving] = useState(false)
  const [filters, setFilters] = useState({ platform: '', checklist_type: '', project_id: '' })
  const params = new URLSearchParams({ workspace_id: String(workspaceId), archived: String(archived), offset: String(offset) })
  Object.entries(filters).forEach(([name, value]) => { if (value) params.set(name, value) })
  const { data, error, loading, reload } = usePage<{
    checklists: Checklist[]; total: number; platforms: string[]; checklist_types: string[]
  }>(`/me/tester-checklists?${params}`)

  function filter(name: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [name]: value }))
    setOffset(0)
    setViewing(undefined)
  }

  async function archive(checklist: Checklist) {
    setArchiving(true)
    setArchiveError('')
    try {
      await api<void>(`/tester-checklists/${checklist.id}`, { method: 'DELETE' })
      setViewing(undefined)
      if (offset > 0 && data?.checklists.length === 1) setOffset(offset - PAGE_SIZE)
      reload()
    } catch (requestError) {
      setArchiveError(errorMessage(requestError))
    } finally {
      setArchiving(false)
    }
  }

  if (editor !== undefined) return (
    <ChecklistEditor checklist={editor} workspaceId={workspaceId} projects={projects}
      onCancel={() => setEditor(undefined)} onSaved={() => {
        setEditor(undefined); setFilters({ platform: '', checklist_type: '', project_id: '' }); setOffset(0); reload()
      }} />
  )

  if (viewing) {
    const project = projects.find((item) => item.id === viewing.project_id)
    const count = checklistItemCount(viewing.content_markdown)
    return <section className="testing-checklist-screen">
      <ChecklistScreenHeading title={viewing.name} onBack={() => setViewing(undefined)} disabled={archiving}>
        {!viewing.is_archived && <>
          <button type="button" className="button button-outline button-small" disabled={archiving}
            onClick={() => { setEditor(viewing); setViewing(undefined) }}>Edit checklist</button>
          <button type="button" className="button button-outline button-small" disabled={archiving}
            onClick={() => void archive(viewing)}>{archiving ? 'Archiving…' : 'Archive'}</button>
        </>}
      </ChecklistScreenHeading>
      <ChecklistTags platform={viewing.platform} type={viewing.checklist_type} project={project?.name} />
      {archiveError && <p role="alert">{archiveError}</p>}
      <div className="testing-checklist-detail-grid">
        <section className="panel testing-checklist-section">
          <h3>Checklist items ({count})</h3>
          <ChecklistPreview markdown={viewing.content_markdown} />
        </section>
        <aside className="panel testing-checklist-section">
          <h3>Details</h3>
          <dl className="testing-checklist-facts">
            {viewing.description && <div><dt>Description</dt><dd className="testing-checklist-description">{viewing.description}</dd></div>}
            <div><dt>Project</dt><dd>{project?.name ?? 'Any project'}</dd></div>
            <div><dt>Last updated</dt><dd><time dateTime={viewing.updated_at}>{formatTaskDate(viewing.updated_at)}</time></dd></div>
          </dl>
        </aside>
      </div>
    </section>
  }

  return <section className="testing-checklists" aria-labelledby="testing-checklists-title">
    <div className="testing-checklists-heading">
      <h2 id="testing-checklists-title">My Checklists</h2>
      {!archived && <button className="button button-primary button-small" onClick={() => setEditor(null)}>Create checklist</button>}
    </div>
    <div className="testing-hub-filters testing-queue-filters">
      <label>Platform <select value={filters.platform} onChange={(event) => filter('platform', event.target.value)}>
        <option value="">All platforms</option>
        {[...new Set([...(data?.platforms ?? []), filters.platform].filter(Boolean))].map((platform) => <option key={platform}>{platform}</option>)}
      </select></label>
      <label>Type <select value={filters.checklist_type} onChange={(event) => filter('checklist_type', event.target.value)}>
        <option value="">All types</option>
        {[...new Set([...(data?.checklist_types ?? []), filters.checklist_type].filter(Boolean))].map((type) => <option key={type}>{type}</option>)}
      </select></label>
      <label>Project <select value={filters.project_id} onChange={(event) => filter('project_id', event.target.value)}>
        <option value="">All projects</option>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select></label>
      <label>Show <select value={String(archived)} onChange={(event) => {
        setArchived(event.target.value === 'true'); setOffset(0); setViewing(undefined); setArchiveError('')
        setFilters({ platform: '', checklist_type: '', project_id: '' })
      }}><option value="false">Active</option><option value="true">Archived</option></select></label>
    </div>
    {loading && <p role="status">Loading checklists…</p>}
    {error && <p role="alert">{error} <button className="button button-outline" onClick={reload}>Retry</button></p>}
    {data && <>
      {data.checklists.length === 0 && <p>{Object.values(filters).some(Boolean) ? 'No checklists match these filters.' : archived ? 'No archived checklists.' : 'No checklists yet.'}</p>}
      <ul className="testing-checklist-grid">
        {data.checklists.map((checklist) => {
          const checks = checklistItemCount(checklist.content_markdown)
          const project = projects.find((item) => item.id === checklist.project_id)
          return <li className="panel testing-checklist-card" key={checklist.id}>
            {checklist.platform && <span className="testing-queue-status">{checklist.platform}</span>}
            <h3>{checklist.name}</h3>
            <p>{checklist.checklist_type} · {checks} {checks === 1 ? 'check' : 'checks'}</p>
            <p>{project?.name ?? 'Personal'} · Updated <time dateTime={checklist.updated_at}>{formatTaskDate(checklist.updated_at)}</time></p>
            <div className="testing-checklist-card-actions">
              <button className="button button-outline button-small" onClick={() => { setViewing(checklist); setArchiveError('') }}>Open checklist</button>
              {!archived && <button className="button button-outline button-small" onClick={() => { setEditor(checklist); setViewing(undefined) }}>Edit</button>}
            </div>
          </li>
        })}
      </ul>
      <Pagination offset={offset} total={data.total} onChange={(value) => { setViewing(undefined); setOffset(value) }} />
    </>}
  </section>
}

export default function TestingHub({ workspaceId, workspaceName, userId, projects }: Props) {
  const [section, setSection] = useState<'queue' | 'checklists' | 'active' | 'history'>('queue')
  const [sessionId, setSessionId] = useState<number>()
  const sections = [
    { id: 'queue', label: 'Testing Queue' }, { id: 'checklists', label: 'My Checklists' },
    { id: 'active', label: 'Active Testing' }, { id: 'history', label: 'Test History' },
  ] as const
  return <div className="work-page testing-hub">
    <WorkspacePageHeading label={workspaceName} title="Testing Hub" />
    <nav className="testing-hub-actions" aria-label="Testing Hub sections">
      {sections.map(({ id, label }) => <button key={id} type="button"
        className={`button button-small ${section === id ? 'button-primary' : 'button-outline'}`} aria-pressed={section === id}
        onClick={() => { if (section !== id) { setSection(id); setSessionId(undefined) } }}>{label}</button>)}
    </nav>
    {section === 'queue' && <TestingQueue workspaceId={workspaceId} userId={userId} projects={projects}
      onSessionOpened={(id) => { setSessionId(id); setSection('active') }} />}
    {section === 'checklists' && <MyChecklists workspaceId={workspaceId} projects={projects} />}
    {section === 'active' && <TestingSessions workspaceId={workspaceId}
      sessionId={sessionId} onSelect={setSessionId}
      onCompleted={(id) => { setSessionId(id); setSection('history') }} />}
    {section === 'history' && <TestHistory key={workspaceId} workspaceId={workspaceId} projects={projects}
      expandedId={sessionId} onExpand={setSessionId} />}
  </div>
}
