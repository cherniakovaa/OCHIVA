import type { ApiUser, WorkspaceRole } from '../api/users'
import { getMemberDisplayName } from '../components/memberProfile'
import WorkPage from '../features/work/WorkPage'

export default function MyWorkPage({ workspaceId, role, user }: {
  workspaceId: number
  role: WorkspaceRole
  user: ApiUser
}) {
  return <WorkPage
    workspaceId={workspaceId}
    role={role}
    ownerId={user.id}
    ownerName={getMemberDisplayName(user)}
    ownerAvatarUrl={user.avatar_url}
    initialFilter={role === 'Admin' || role === 'PM' ? 'personal' : 'all'}
  />
}
