import smtplib
from email.message import EmailMessage

from app.core.config import settings


class EmailNotConfiguredError(RuntimeError):
    pass


def _send_email(*, recipient: str, subject: str, body: str) -> None:
    if not all((settings.smtp_host, settings.smtp_from_email)):
        raise EmailNotConfiguredError("Email delivery is not configured. Set SMTP_HOST and SMTP_FROM_EMAIL.")

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.smtp_from_email
    message["To"] = recipient
    message.set_content(body)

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


def send_workspace_invitation(*, recipient: str, workspace_name: str, invitation_url: str) -> None:
    _send_email(
        recipient=recipient,
        subject=f"Invitation to join {workspace_name} on OCHIVA",
        body=(
            f"You have been invited to join {workspace_name} on OCHIVA as a Workspace Member.\n\n"
            f"Create your account or sign in using this link (valid for 7 days):\n{invitation_url}\n"
        ),
    )


def send_account_verification(*, recipient: str, code: str, expires_minutes: int) -> None:
    _send_email(
        recipient=recipient,
        subject="Your OCHIVA verification code",
        body=(
            "Welcome to OCHIVA!\n\nYour email verification code is:\n\n"
            f"{code}\n\nThis code expires in {expires_minutes} minutes.\n\n"
            "Enter the code in OCHIVA to verify your email address.\n"
            "If you did not request this code, you can ignore this email.\n"
        ),
    )


def send_email_change_confirmation(*, recipient: str, code: str, expires_minutes: int) -> None:
    _send_email(
        recipient=recipient,
        subject="Confirm your new OCHIVA email address",
        body=(
            "Your OCHIVA email change code is:\n\n"
            f"{code}\n\nEnter this code in your account settings.\n"
            f"This code expires in {expires_minutes} minutes.\n\n"
            "If you did not request this change, please secure your account.\n"
        ),
    )
