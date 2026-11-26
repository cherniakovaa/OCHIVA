import { useEffect, useId, useState } from 'react'
import { createWorkspaceQualification, getWorkspaceQualifications, workspacePositionLabel, type QualificationCatalog, type QualifiedRole, type WorkspacePosition, type WorkspaceRole } from '../api/users'

type Props<T extends WorkspaceRole> = {
  workspaceId: number
  roles: readonly T[]
  value: WorkspacePosition<T> | undefined
  onChange: (position: WorkspacePosition<T>) => void
  disabled: boolean
  autoFocus?: boolean
}

export function hasWorkspaceQualification(role?: WorkspaceRole): role is QualifiedRole {
  return role === 'Employee' || role === 'Tester'
}

export default function WorkspacePositionFields<T extends WorkspaceRole>({ workspaceId, roles, value, onChange, disabled, autoFocus }: Props<T>) {
  const id = useId()
  const [catalog, setCatalog] = useState<QualificationCatalog>()
  const [custom, setCustom] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const role = value?.role
  const qualifiedRole: QualifiedRole | undefined = hasWorkspaceQualification(role) ? role : undefined
  const qualifications = qualifiedRole ? catalog?.[qualifiedRole] : undefined
  const selectedQualification = value?.qualification

  useEffect(() => {
    const controller = new AbortController()
    getWorkspaceQualifications(workspaceId, localStorage.getItem('access_token') ?? '', controller.signal)
      .then(setCatalog)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load qualifications.')
      })
    return () => controller.abort()
  }, [workspaceId])

  async function addQualification() {
    if (!role || !qualifiedRole || !catalog || !name.trim() || disabled || saving) return
    setSaving(true)
    setError('')
    try {
      const created = await createWorkspaceQualification(workspaceId, qualifiedRole, name.trim(), localStorage.getItem('access_token') ?? '')
      setCatalog({ ...catalog, [qualifiedRole]: [...catalog[qualifiedRole], created] })
      onChange({ role, qualification: created })
      setCustom(false)
      setName('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add the qualification.')
    } finally {
      setSaving(false)
    }
  }

  return <>
    <label htmlFor={id + '-role'}>Workspace role</label>
    <select id={id + '-role'} required autoFocus={autoFocus} value={role ?? ''} disabled={disabled || saving} onChange={(event) => {
      const next = roles.find((item) => item === event.currentTarget.value)
      if (!next) return
      onChange({ role: next, qualification: null })
      setCustom(false)
      setName('')
      if (catalog) setError('')
    }}>
      <option value="" disabled>Choose a role</option>
      {roles.map((item) => <option key={item} value={item}>{workspacePositionLabel({ role: item })}</option>)}
    </select>
    {role && qualifiedRole && <>
      <label htmlFor={id + '-qualification'}>Qualification</label>
      <select id={id + '-qualification'} required disabled={disabled || saving || !catalog}
        value={selectedQualification && qualifications?.includes(selectedQualification) ? selectedQualification : ''}
        onChange={(event) => onChange({ role, qualification: event.currentTarget.value })}>
        <option value="" disabled>{catalog ? 'Choose a qualification' : 'Loading qualifications…'}</option>
        {qualifications?.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      {error && <p className="project-error" role="alert">{error}</p>}
      {custom ? <>
        <label htmlFor={id + '-custom'}>New qualification</label>
        <input id={id + '-custom'} maxLength={80} value={name} disabled={disabled || saving} onChange={(event) => setName(event.currentTarget.value)} onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void addQualification()
          }
        }} />
        <div className="dialog-actions">
          <button className="button button-outline button-small" type="button" disabled={disabled || saving} onClick={() => { setCustom(false); setName(''); setError('') }}>Cancel</button>
          <button className="button button-outline button-small" type="button" disabled={disabled || saving || !name.trim()} onClick={() => void addQualification()}>{saving ? 'Adding…' : 'Add qualification'}</button>
        </div>
      </> : <button className="button button-outline button-small workspace-add-qualification" type="button"
        disabled={disabled || !catalog} onClick={() => setCustom(true)}>Add qualification</button>}
    </>}
  </>
}
