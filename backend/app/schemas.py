from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

from .models import AlertStatus, SpecialistAvailability

Category = Literal[
    "traffic_stop",
    "person_detained",
    "arrest",
    "search",
    "multiple_units",
    "helicopter",
    "other",
    "not_sure",
]


class LocationCheckRequest(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class LocationCheckResponse(BaseModel):
    inside_city: bool
    approximate_address: str | None = None
    jurisdiction: str | None = None


class AlertCreate(LocationCheckRequest):
    accuracy_meters: float | None = Field(default=None, ge=0, le=100000)
    category: Category | None = None
    unit_count: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=280)


class AlertUpdate(BaseModel):
    status: AlertStatus | None = None
    assigned_to: str | None = Field(default=None, max_length=120)
    staff_note: str | None = Field(default=None, max_length=2000)


class AlertOut(BaseModel):
    id: int
    latitude: float
    longitude: float
    accuracy_meters: float | None
    approximate_address: str
    category: str | None
    unit_count: str | None
    note: str | None
    status: AlertStatus
    assigned_to: str | None
    staff_note: str | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SpecialistCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr | None = None
    role: str = Field(default="Police Accountability Specialist", min_length=2, max_length=80)
    availability: SpecialistAvailability = SpecialistAvailability.AVAILABLE


class SpecialistUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    email: EmailStr | None = None
    role: str | None = Field(default=None, min_length=2, max_length=80)
    availability: SpecialistAvailability | None = None
    active: bool | None = None


class SpecialistOut(BaseModel):
    id: int
    name: str
    email: str | None
    role: str
    availability: SpecialistAvailability
    active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
