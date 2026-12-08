import { Fragment, useState } from 'react'
import { Link } from 'react-router'
import { downloadTaskAttachment } from '../../api/taskAttachments'
import DatePicker from '../../components/DatePicker'
import { ResultBadge, type SessionDetail } from './TestingSessions'
import ReturnToFixes from './ReturnToFixes'
import { errorMessage, usePage } from './testingRequests'
import './testHistory.css'

const pageSize = 10
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const formatDate = (date: string) => dateTime.format(new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(date) ? date : date + 'Z'))
const formatDay = (date: string) => shortDate.format(new Date(date + 'T00:00:00'))
const results = ['Passed', 'Failed', 'Blocked'] as const
const resultIcons: Record<string, string> = { Passed: '✓', Failed: '×', Blocked: '!', 'Not tested': '○', 'Not applicable': '–' }
type HistoryRow = Pick<SessionDetail, 'id' | 'task_title' | 'task_id' | 'project_id' | 'project_name' | 'checklist_name' | 'status' | 'completed_at'> & {
  checks_passed: number
  checks_total: number
}
type HistoryPage = { sessions: HistoryRow[]; total: number; outcomes: Record<string, number> }
type ReturnEvent = { testing_session_id: number | null; reason: string | null; attachment_id: number | null; attachment_name: string | null }

function ReturnDetails({ row, session }: { row: HistoryRow; session: SessionDetail }) {
  const taskPath = '/projects/' + row.project_id + '/tasks/' + row.task_id
  const { data, error, loading, reload } = usePage<ReturnEvent[]>(taskPath + '/status-history')
  const event = data?.find((item) => item.testing_session_id === row.id && item.reason)
  const attachmentId = event?.attachment_id
  const attachmentName = event?.attachment_name
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')

  async function download(id: number, name: string) {
    setDownloading(true)
    setDownloadError('')
    try {
      const url = URL.createObjectURL(await downloadTaskAttachment(taskPath, id))
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      setDownloadError(errorMessage(failure))
    } finally {
      setDownloading(false)
    }
  }

  return <section>
    <h3>Reason for return</h3>
    {loading && <p role="status">Loading return details…</p>}
    {error && <p role="alert">{error} <button type="button" className="button button-outline button-small" onClick={reload}>Retry</button></p>}
    {data && (event?.reason ? <p className="test-history-reason">{event.reason}</p>
      : session.can_return_for_fixes ? <ReturnToFixes taskId={row.task_id} taskPath={taskPath} sessionId={row.id}
        failedChecks={session.results.filter((result) => result.result === 'Failed')} onReturned={reload} />
      : <p>No return recorded for this session.</p>)}
    {attachmentId != null && attachmentName && <>
      <h3>Attachment</h3>
      <button type="button" className="button button-outline test-history-attachment" disabled={downloading}
        onClick={() => void download(attachmentId, attachmentName)}>
        <span aria-hidden="true">↓</span> {downloading ? 'Downloading…' : attachmentName}
      </button>
    </>}
    {downloadError && <p role="alert">{downloadError}</p>}
  </section>
}

function HistoryDetails({ row }: { row: HistoryRow }) {
  const { data, error, loading, reload } = usePage<SessionDetail>('/testing-sessions/' + row.id)
  if (loading) return <p role="status">Loading test details…</p>
  if (error) return <p role="alert">{error} <button type="button" className="button button-outline button-small" onClick={reload}>Retry</button></p>
  if (!data) return null
  return <div className="test-history-details" data-has-return={row.status === 'Failed'}>
    <section>
      <h3>Test details</h3>
      <dl>
        <div><dt>Checklist</dt><dd>{data.checklist_name}</dd></div>
        <div><dt>Project</dt><dd>{row.project_name}</dd></div>
        {row.completed_at && <div><dt>Completed (UTC)</dt><dd>{formatDate(row.completed_at)}</dd></div>}
        <div><dt>Tester</dt><dd>{data.tester_name}</dd></div>
      </dl>
      <Link to={'/projects/' + row.project_id + '?task=' + row.task_id}>Open task</Link>
    </section>
    <section>
      <h3>Checklist results ({data.results.length})</h3>
      <ul className="test-history-checklist">
        {data.results.map((item) => {
          const label = <><span className="test-history-symbol" data-result={item.result} aria-label={item.result} role="img">
            {resultIcons[item.result]}
          </span>{item.item_text}</>
          return <li key={item.id}>
            {item.expected_result || item.actual_result || item.comment ? <details>
              <summary>{label}</summary>
              <dl>
                {item.expected_result && <div><dt>Expected</dt><dd>{item.expected_result}</dd></div>}
                {item.actual_result && <div><dt>Actual</dt><dd>{item.actual_result}</dd></div>}
                {item.comment && <div><dt>Comment</dt><dd>{item.comment}</dd></div>}
              </dl>
            </details> : <span className="test-history-check">{label}</span>}
          </li>
        })}
      </ul>
    </section>
    {row.status === 'Failed' && <ReturnDetails row={row} session={data} />}
  </div>
}

export default function TestHistory({ workspaceId, projects, expandedId, onExpand }: {
  workspaceId: number
  projects: { id: number; name: string }[]
  expandedId?: number
  onExpand: (id?: number) => void
}) {
  const [filters, setFilters] = useState({ search: '', project_id: '', result: '', completed_from: '', completed_to: '' })
  const [page, setPage] = useState(1)
  const validDates = !filters.completed_from || !filters.completed_to || filters.completed_from <= filters.completed_to
  const query = new URLSearchParams({ workspace_id: String(workspaceId), limit: String(pageSize), offset: String((page - 1) * pageSize) })
  Object.entries(filters).forEach(([name, value]) => { if (value) query.set(name, value) })
  const { data, error, loading, reload } = usePage<HistoryPage>('/me/testing-sessions?' + query)
  const totalCompleted = Object.values(data?.outcomes ?? {}).reduce((sum, count) => sum + count, 0)
  const pages = Math.ceil((data?.total ?? 0) / pageSize)
  const pageStart = Math.max(1, Math.min(page - 1, pages - 2))
  const visiblePages = Array.from({ length: Math.min(3, pages) }, (_, index) => pageStart + index)

  function filter(name: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [name]: value }))
    changePage(1)
  }

  function changePage(next: number) {
    setPage(next)
    onExpand()
  }

  return <section className="panel testing-hub-panel test-history">
    <header>
      <h2>Test History</h2>
      <p>Completed testing sessions and their results.</p>
    </header>
    <div className="test-history-stats">
      {['Completed sessions', ...results.filter((result) => result !== 'Blocked' || data?.outcomes.Blocked)].map((label) => {
        const isTotal = label === 'Completed sessions'
        const count = isTotal ? totalCompleted : data?.outcomes[label] ?? 0
        return <div className="test-history-stat" key={label} data-result={label}>
          <span className="test-history-symbol" aria-hidden="true" data-result={label}>{resultIcons[label] ?? '▤'}</span>
          <div>{label}<strong>{data && validDates ? count : '—'}</strong></div>
          {!isTotal && totalCompleted > 0 && validDates && <span className="test-history-percent">{Math.round(100 * count / totalCompleted)}%</span>}
        </div>
      })}
    </div>
    <div className="test-history-filters">
      <input type="search" aria-label="Search in history" placeholder="Search in history…" value={filters.search} maxLength={120}
        onChange={(event) => filter('search', event.target.value)} />
      <select aria-label="Project" value={filters.project_id} onChange={(event) => filter('project_id', event.target.value)}>
        <option value="">All projects</option>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
      <select aria-label="Result" value={filters.result} onChange={(event) => filter('result', event.target.value)}>
        <option value="">All results</option>
        {results.map((result) => <option key={result}>{result}</option>)}
      </select>
      <details className="test-history-date">
        <summary>{[filters.completed_from, filters.completed_to].some(Boolean)
          ? (filters.completed_from ? formatDay(filters.completed_from) : 'Any start') + ' – ' + (filters.completed_to ? formatDay(filters.completed_to) : 'Any end')
          : 'All dates'}</summary>
        <div className="panel">
          <DatePicker label="From" value={filters.completed_from || null} onChange={(value) => filter('completed_from', value ?? '')} />
          <DatePicker label="To" value={filters.completed_to || null} onChange={(value) => filter('completed_to', value ?? '')} />
        </div>
      </details>
    </div>
    {!validDates && <p role="alert">Choose an end date on or after the start date.</p>}
    {validDates && loading && <p role="status">Loading test history…</p>}
    {validDates && error && <p role="alert">{error} <button type="button" className="button button-outline button-small" onClick={reload}>Retry</button></p>}
    {validDates && data && (data.total > 0 ? <>
      <div className="test-history-table-scroll">
        <table className="test-history-table" aria-label="Completed testing sessions">
          <thead><tr>{['Task', 'Project', 'Checklist', 'Result', 'Checks passed', 'Completed (UTC)', 'View result'].map((column) =>
            <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{data.sessions.map((row) => {
            const expanded = row.id === expandedId
            const toggle = () => onExpand(expanded ? undefined : row.id)
            return <Fragment key={row.id}>
              <tr data-expanded={expanded} data-result={row.status}>
                <th scope="row"><button type="button" className="test-history-task" aria-expanded={expanded}
                  onClick={toggle}><span aria-hidden="true">{expanded ? '⌄' : '›'}</span>{row.task_title}</button></th>
                <td>{row.project_name}</td>
                <td>{row.checklist_name}</td>
                <td><ResultBadge result={row.status} /></td>
                <td><div className="test-history-progress">{row.checks_passed} / {row.checks_total}
                  <progress aria-label="Checks passed" max={Math.max(1, row.checks_total)} value={row.checks_passed} /></div></td>
                <td>{row.completed_at && <time dateTime={row.completed_at}>{formatDate(row.completed_at)}</time>}</td>
                <td><button type="button" className="icon-button test-history-view" aria-label={(expanded ? 'Hide' : 'View') + ' result for ' + row.task_title}
                  aria-expanded={expanded} onClick={toggle}><span aria-hidden="true" /></button></td>
              </tr>
              {expanded && <tr className="test-history-expanded"><td colSpan={7}><HistoryDetails row={row} /></td></tr>}
            </Fragment>
          })}</tbody>
        </table>
      </div>
      <footer className="test-history-footer">
        <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, data.total)} of {data.total} results</span>
        {pages > 1 && <nav aria-label="History pages">
          <button type="button" className="button button-outline button-small" aria-label="Previous page" disabled={page === 1} onClick={() => changePage(page - 1)}>‹</button>
          {visiblePages.map((number) => <button key={number} type="button" className={'button button-small ' + (page === number ? 'button-primary' : 'button-outline')}
            aria-current={page === number ? 'page' : undefined} onClick={() => changePage(number)}>{number}</button>)}
          <button type="button" className="button button-outline button-small" aria-label="Next page" disabled={page === pages} onClick={() => changePage(page + 1)}>›</button>
        </nav>}
      </footer>
    </> : <p>No completed sessions match these filters.</p>)}
  </section>
}
