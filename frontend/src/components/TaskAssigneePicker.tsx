import { useId, useState } from 'react'
import UserAvatar from './UserAvatar'
import { getMemberInitials } from './memberProfile'

type Props = {
  members: ReadonlyMap<number, { name: string; position?: string; avatarUrl?: string | null; cacheKey: string }>
  initialIds?: number[]
  disabled: boolean
  fieldName?: 'assignee_ids' | 'viewer_ids'
}

export default function TaskAssigneePicker({ members, initialIds, disabled, fieldName = 'assignee_ids' }: Props) {
  const pickerId = useId()
  const isVisibility = fieldName === 'viewer_ids'
  const [selectedIds, setSelectedIds] = useState(initialIds ?? [])
  const available = Array.from(members).filter(([id]) => !selectedIds.includes(id))

  return (
    <>
      <label htmlFor={pickerId}>{isVisibility ? "People with access" : "Assignees"}</label>
      <div className="task-assignee-picker">
        <span aria-hidden="true">+</span>
        <select
          id={pickerId}
          className="project-select"
          value=""
          disabled={disabled || available.length === 0}
          onChange={(event) => {
            const id = Number(event.currentTarget.value)
            if (members.has(id)) setSelectedIds((ids) => [...ids, id])
          }}
        >
          <option value="" disabled>
            {available.length ? (isVisibility ? 'Add viewer' : 'Add assignee') : 'No more people available'}
          </option>
          {available.map(([id, { name, position }]) => <option key={id} value={id}>{name}{position && ` · ${position}`}</option>)}
        </select>
      </div>
      {selectedIds.length > 0 && (
        <ul className="task-assignee-list">
          {selectedIds.map((id) => {
            const member = members.get(id)
            const name = member?.name ?? 'Project member'
            return (
              <li key={id}>
                <input type="hidden" name={fieldName} value={id} />
                <UserAvatar className="users-avatar" avatarUrl={member?.avatarUrl} cacheKey={member?.cacheKey ?? String(id)} initials={getMemberInitials(name)} alt={name} />
                <span>{name}{member?.position && ` · ${member.position}`}</span>
                <button
                  type="button"
                  className="task-assignee-remove"
                  aria-label={`Remove ${name}`}
                  disabled={disabled}
                  onClick={() => setSelectedIds((ids) => ids.filter((selectedId) => selectedId !== id))}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
