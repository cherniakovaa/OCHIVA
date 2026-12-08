import { Feedback } from './feedback/Notifications'
import { useEffect, useId, useRef, useState } from 'react'
import { createWorkspaceQualification, deleteWorkspaceQualification, getWorkspaceQualifications, workspacePositionLabel, type QualificationCatalog, type QualifiedRole, type WorkspacePosition, type WorkspaceRole } from '../api/users'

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
  const [customCatalog, setCustomCatalog] = useState<QualificationCatalog>()
  const [custom, setCustom] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const role = value?.role
  const qualifiedRole: QualifiedRole | undefined = hasWorkspaceQualification(role) ? role : undefined
  const qualifications = qualifiedRole ? catalog?.[qualifiedRole] : undefined
  const selectedQualification = value?.qualification
  const canDelete = qualifiedRole && selectedQualification && customCatalog?.[qualifiedRole].includes(selectedQualification)

  useEffect(() => {
    const controller = new AbortController()
    const token = localStorage.getItem('access_token') ?? ''
    Promise.all([
      getWorkspaceQualifications(workspaceId, token, controller.signal),
      getWorkspaceQualifications(workspaceId, token, controller.signal, true),
    ]).then(([options, customOptions]) => {
      if (controller.signal.aborted) return
      setCatalog(options)
      setCustomCatalog(customOptions)
    })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load qualifications.')
      })
    return () => controller.abort()
  }, [workspaceId])

  useEffect(() => {
    const dialog = deleteDialog.current
    if (confirmDelete && dialog && !dialog.open) dialog.showModal()
  }, [confirmDelete])

  async function addQualification() {
    if (!role || !qualifiedRole || !catalog || !name.trim() || disabled || saving) return
    setSaving(true)
    setError('')
    try {
      const created = await createWorkspaceQualification(workspaceId, qualifiedRole, name.trim(), localStorage.getItem('access_token') ?? '')
      setCatalog({ ...catalog, [qualifiedRole]: [...catalog[qualifiedRole], created] })
      setCustomCatalog((current) => current && { ...current, [qualifiedRole]: [...current[qualifiedRole], created] })
      onChange({ role, qualification: created })
      setCustom(false)
      setName('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add the qualification.')
    } finally {
      setSaving(false)
    }
  }

  async function removeQualification() {
    if (!role || !qualifiedRole || !selectedQualification || !canDelete || disabled || saving) return
    setSaving(true)
    setDeleteError('')
    try {
      await deleteWorkspaceQualification(workspaceId, qualifiedRole, selectedQualification, localStorage.getItem('access_token') ?? '')
      setCatalog((current) => current && { ...current, [qualifiedRole]: current[qualifiedRole].filter((item) => item !== selectedQualification) })
      setCustomCatalog((current) => current && { ...current, [qualifiedRole]: current[qualifiedRole].filter((item) => item !== selectedQualification) })
      onChange({ role, qualification: null })
      deleteDialog.current?.close()
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : 'Could not delete the qualification.')
    } finally {
      setSaving(false)
    }
  }

  return <>
    <label htmlFor={id + '-role'}>Workspace role</label>
    <select id={id + '-role'} name="role" required data-required-message="Select a Workspace role." autoFocus={autoFocus} value={role ?? ''} disabled={disabled || saving} onChange={(event) => {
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
      <select id={id + '-qualification'} name="qualification" required data-required-message="Select a qualification." disabled={disabled || saving || !catalog}
        value={selectedQualification && qualifications?.includes(selectedQualification) ? selectedQualification : ''}
        onChange={(event) => onChange({ role, qualification: event.currentTarget.value })}>
        <option value="" disabled>{catalog ? 'Choose a qualification' : 'Loading qualifications…'}</option>
        {qualifications?.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      {error && <Feedback>{error}</Feedback>}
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
      </> : <div className="dialog-actions workspace-add-qualification">
        <button className="button button-outline button-small" type="button"
          disabled={disabled || !catalog} onClick={() => setCustom(true)}>Add qualification</button>
        {canDelete && <button className="button button-danger button-small" type="button" aria-haspopup="dialog"
          disabled={disabled || saving} onClick={() => setConfirmDelete(true)}>Delete qualification</button>}
      </div>}
    </>}
    {confirmDelete && <dialog ref={deleteDialog} className="project-dialog project-member-dialog project-confirmation"
      aria-labelledby={id + '-delete-title'} aria-describedby={id + '-delete-copy'}
      onCancel={(event) => { if (saving) event.preventDefault() }}
      onClose={() => { setConfirmDelete(false); setDeleteError('') }}>
      <h2 id={id + '-delete-title'}>Delete qualification?</h2>
      <p id={id + '-delete-copy'}>Remove “{selectedQualification}” from this Workspace? This cannot be undone.</p>
      {deleteError && <Feedback>{deleteError}</Feedback>}
      <div className="dialog-actions">
        <button className="button button-outline button-small" type="button" autoFocus disabled={saving} onClick={() => deleteDialog.current?.close()}>Cancel</button>
        <button className="button button-danger button-small" type="button" disabled={saving} onClick={() => void removeQualification()}>
          {saving ? 'Deleting…' : 'Delete qualification'}
        </button>
      </div>
    </dialog>}
  </>
}
