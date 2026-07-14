from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "sqlite:///./community_watch_sd.db"
    staff_access_key: str = "change-this-before-deployment"
    cors_origins: str = "http://localhost:5173"
    copstop_complaint_url: str = "https://copstopsd.org/complaint"
    resend_api_key: str = ""
    alert_recipients: str = ""
    alert_from_email: str = "Community Watch SD <alerts@potcsd.org>"
    staff_dashboard_url: str = "http://localhost:5173/staff"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def alert_recipient_list(self) -> list[str]:
        return [email.strip() for email in self.alert_recipients.split(",") if email.strip()]


settings = Settings()
