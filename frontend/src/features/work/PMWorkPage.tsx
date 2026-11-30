import { useState } from 'react'
import { pmWork } from './mockData'
import WorkPage from './WorkPage'
import UserAvatar from '../../components/UserAvatar'
import { getMemberInitials } from '../../components/memberProfile'

type Props = { workspaceName: string }

export default function PMWorkPage({ workspaceName }: Props) {
  const [selectedManagerId, setSelectedManagerId] = useState('all')
  const selectedManager = pmWork.find((manager) => String(manager.id) === selectedManagerId)
  const managers = selectedManager ? [selectedManager] : pmWork

  return (
    <div className="work-page pm-work-page">
      <div className="content-heading work-page-heading">
        <div>
          <span className="eyebrow">{workspaceName} · ADMINISTRATION</span>
          <h1>PM Work</h1>
          <p>Monitor the work of Project Managers in this Workspace.</p>
        </div>
        <label className="pm-work-manager-picker">
          <span>Project Manager</span>
          <select value={selectedManagerId} onChange={(event) => setSelectedManagerId(event.target.value)}>
            <option value="all">All Project Managers</option>
            {pmWork.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
          </select>
        </label>
      </div>

      <div className="pm-work-manager-list">
        {managers.map((manager) => (
          <section className="pm-work-manager-section" key={manager.id} aria-labelledby={`pm-work-manager-${manager.id}`}>
            <header className="pm-work-manager-heading">
              <div className="pm-work-manager-identity">
                <UserAvatar
                  className="pm-work-manager-avatar"
                  avatarUrl={manager.avatarUrl}
                  cacheKey={`pm-work-manager-${manager.id}`}
                  alt={`${manager.name} profile photo`}
                  initials={getMemberInitials(manager.name)}
                />
                <div>
                <span className="panel-kicker">PROJECT MANAGER</span>
                <h2 id={`pm-work-manager-${manager.id}`}>{manager.name}</h2>
                </div>
              </div>
              <div className="pm-work-manager-summary">
                <span>{manager.projects.length} projects · {manager.tasks.length} tasks</span>
                <div className="pm-work-manager-projects" aria-label={`Projects managed by ${manager.name}`}>
                  {manager.projects.map((project) => <span key={project.id}>{project.name}</span>)}
                </div>
              </div>
            </header>
            <WorkPage
              workspaceName={workspaceName}
              role="Admin"
              ownerId={manager.id}
              ownerName={manager.name}
              ownerAvatarUrl={manager.avatarUrl}
              initialTasks={manager.tasks}
              initialFilter="all"
              allowCreate={false}
              allowMove={false}
              showHeader={false}
            />
          </section>
        ))}
      </div>
    </div>
  )
}
