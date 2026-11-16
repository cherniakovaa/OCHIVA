from pydantic import BaseModel, ConfigDict, field_validator


NOTIFICATION_KEYS = {
    "task_assignments",
    "task_status_changes",
    "tasks_returned_for_correction",
    "deadline_reminders",
    "meetings",
    "project_membership_changes",
    "workspace_invitations",
}

DEFAULT_NOTIFICATIONS = {key: True for key in NOTIFICATION_KEYS}


class NotificationPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_assignments: bool = True
    task_status_changes: bool = True
    tasks_returned_for_correction: bool = True
    deadline_reminders: bool = True
    meetings: bool = True
    project_membership_changes: bool = True
    workspace_invitations: bool = True


class UserPreferencesResponse(BaseModel):
    notifications: NotificationPreferences


class UserPreferencesUpdate(BaseModel):
    notifications: NotificationPreferences
