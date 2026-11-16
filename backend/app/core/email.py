import smtplib
from email.message import EmailMessage

from app.core.config import settings


class EmailNotConfiguredError(RuntimeError):
    pass


def send_workspace_invitation(*, recipient: str, workspace_name: str, invitation_url: str) -> None:
    if not all((settings.smtp_host, settings.smtp_from_email)):
        raise EmailNotConfiguredError("Email delivery is not configured. Set SMTP_HOST and SMTP_FROM_EMAIL.")

    message = EmailMessage()
    message["Subject"] = f"Invitation to join {workspace_name} on OCHIVA"
    message["From"] = settings.smtp_from_email
    message["To"] = recipient
    message.set_content(
        f"You have been invited to join {workspace_name} on OCHIVA as a Workspace Member.\n\n"
        f"Create your account or sign in using this link (valid for 7 days):\n{invitation_url}\n"
    )

    if settings.smtp_use_tls:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            server.starttls()
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password or "")
            server.send_message(message)
    else:
        with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password or "")
            server.send_message(message)
