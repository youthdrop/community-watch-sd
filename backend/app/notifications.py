import logging

import httpx

from .config import settings

logger = logging.getLogger(__name__)


async def send_new_alert_email(*, alert_id: int, address: str, latitude: float, longitude: float,
                               category: str | None, unit_count: str | None, note: str | None,
                               created_at: str) -> None:
    recipients = settings.alert_recipient_list
    if not settings.resend_api_key or not recipients:
        logger.warning("Immediate email alert skipped: RESEND_API_KEY or ALERT_RECIPIENTS is not configured")
        return

    directions_url = f"https://www.google.com/maps/dir/?api=1&destination={latitude},{longitude}"
    dashboard_url = settings.staff_dashboard_url
    subject = f"New Community Watch SD alert: {address}"
    text = (
        "A new anonymous police-presence pin was submitted.\n\n"
        f"Alert ID: {alert_id}\n"
        f"Location: {address}\n"
        f"Reported: {created_at}\n"
        f"Category: {category or 'Not provided'}\n"
        f"Police units: {unit_count or 'Not provided'}\n"
        f"Note: {note or 'None'}\n\n"
        f"Directions: {directions_url}\n"
        f"Staff dashboard: {dashboard_url}\n"
    )

    payload = {
        "from": settings.alert_from_email,
        "to": recipients,
        "subject": subject,
        "text": text,
    }
    headers = {
        "Authorization": f"Bearer {settings.resend_api_key}",
        "Content-Type": "application/json",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post("https://api.resend.com/emails", json=payload, headers=headers)
            response.raise_for_status()
    except httpx.HTTPError:
        logger.exception("Unable to send immediate Community Watch SD email alert")
