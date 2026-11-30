import type { ProjectManagerWork, WorkPersonalTask, WorkProject, WorkProjectTask } from './types'

export const workProjects: WorkProject[] = [
  { id: 1, name: 'Website redesign' },
  { id: 2, name: 'Mobile application' },
  { id: 3, name: 'QA automation' },
]

export const pmPersonalTasks: WorkPersonalTask[] = [
  {
    kind: 'personal',
    id: 101,
    project: workProjects[0],
    title: 'Call the client about the homepage requirements',
    description: 'Confirm the final content and delivery expectations.',
    status: 'In Progress',
    priority: 'High',
    dueDate: '2026-12-02',
    ownerId: 10,
    ownerName: 'Karina',
    updatedAt: '2026-11-26T10:30:00Z',
  },
  {
    kind: 'personal',
    id: 102,
    project: null,
    title: 'Prepare the weekly project status report',
    description: null,
    status: 'New',
    priority: 'Medium',
    dueDate: '2026-11-30',
    ownerId: 10,
    ownerName: 'Karina',
    updatedAt: '2026-11-26T09:00:00Z',
  },
]

export const pmProjectTasks: WorkProjectTask[] = [
  {
    kind: 'project',
    id: 201,
    project: workProjects[0],
    title: 'Review homepage implementation',
    status: 'In Testing',
    priority: 'High',
    dueDate: '2026-11-28',
    assignees: ['Nastya'],
    updatedAt: '2026-11-26T11:15:00Z',
  },
  {
    kind: 'project',
    id: 202,
    project: workProjects[1],
    title: 'Confirm mobile release scope',
    status: 'In Progress',
    priority: 'Medium',
    dueDate: '2026-12-04',
    assignees: ['Alina', 'Nastya'],
    updatedAt: '2026-11-25T16:45:00Z',
  },
]

export const pmWork: ProjectManagerWork[] = [
  {
    id: 10,
    name: 'Karina Okuneva',
    avatarUrl: null,
    projects: workProjects.slice(0, 2),
    tasks: [...pmPersonalTasks, ...pmProjectTasks],
  },
  {
    id: 11,
    name: 'Alina Cherniakova',
    avatarUrl: null,
    projects: [workProjects[2]],
    tasks: [
      {
        kind: 'personal',
        id: 103,
        project: workProjects[2],
        title: 'Schedule QA planning meeting',
        description: null,
        status: 'Done',
        priority: 'Medium',
        dueDate: '2026-11-25',
        ownerId: 11,
        ownerName: 'Alina',
        updatedAt: '2026-11-25T14:10:00Z',
      },
      {
        kind: 'project',
        id: 203,
        project: workProjects[2],
        title: 'Review automation test results',
        status: 'In Testing',
        priority: 'High',
        dueDate: '2026-11-29',
        assignees: ['Tester'],
        updatedAt: '2026-11-26T08:20:00Z',
      },
    ],
  },
]
