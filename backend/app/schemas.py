from datetime import date, datetime
from enum import StrEnum

from pydantic import BaseModel, Field, model_validator
from .participation import validate_activity_dates


class UserRole(StrEnum):
    ESTABLISHMENT = "establishment"
    ADMIN = "admin"
    TOURISM = "tourism"
    MARKETING = "marketing"


class TemporaryLeavePeriod(BaseModel):
    start: date
    end: date

    @model_validator(mode="after")
    def validate_period(self):
        if self.end < self.start:
            raise ValueError("El fin de la baja no puede ser anterior al inicio")
        return self


class User(BaseModel):
    id: str
    role: UserRole
    display_name: str
    whatsapp: str | None = None
    establishment_name: str | None = None
    parcel_number: str | None = None
    accommodation_name: str | None = None
    address: str | None = None
    phone: str | None = None
    social_reason: str | None = None
    email: str | None = None
    category_number: int | None = None
    category_numbers: list[int] = Field(default_factory=list)
    accommodation_types: list[str] = Field(default_factory=list)
    habilitation_number: str | None = None
    nomenclature: str | None = None
    neighborhood: str | None = None
    units: int | None = None
    places: int | None = None
    accommodation_type: str | None = None
    registration_date: date | None = None
    commercial_closure_date: date | None = None
    temporary_leave_start: date | None = None
    temporary_leave_end: date | None = None
    temporary_leave_history: list[TemporaryLeavePeriod] = Field(default_factory=list)


class LoginRequest(BaseModel):
    user_id: str | None = Field(default=None, max_length=100)
    habilitation_number: str | None = Field(default=None, max_length=100)
    username: str | None = None
    password: str | None = Field(default=None, max_length=256)


class LoginResponse(BaseModel):
    user: User
    access_token: str


class EstablishmentCreate(BaseModel):
    habilitation_number: str = Field(min_length=1, max_length=100)
    parcel_number: str = Field(min_length=1)
    accommodation_name: str = Field(min_length=2)
    address: str = Field(min_length=3)
    phone: str = Field(min_length=6)
    units: int | None = Field(default=None, ge=0)
    places: int | None = Field(default=None, ge=0)
    accommodation_type: str | None = None
    registration_date: date | None = None
    commercial_closure_date: date | None = None
    temporary_leave_start: date | None = None
    temporary_leave_end: date | None = None
    temporary_leave_history: list[TemporaryLeavePeriod] = Field(default_factory=list)


    @model_validator(mode="after")
    def validate_dates(self):
        validate_activity_dates(self.model_dump())
        return self

class EstablishmentUpdate(BaseModel):
    habilitation_number: str | None = Field(default=None, max_length=100)
    parcel_number: str = Field(min_length=1)
    accommodation_name: str = Field(min_length=2)
    address: str = Field(min_length=3)
    phone: str = Field(min_length=6)
    units: int | None = Field(default=None, ge=0)
    places: int | None = Field(default=None, ge=0)
    accommodation_type: str | None = None
    registration_date: date | None = None
    commercial_closure_date: date | None = None
    temporary_leave_start: date | None = None
    temporary_leave_end: date | None = None
    temporary_leave_history: list[TemporaryLeavePeriod] = Field(default_factory=list)


    @model_validator(mode="after")
    def validate_dates(self):
        validate_activity_dates(self.model_dump())
        return self

class CorrectionRequestCreate(BaseModel):
    field_name: str = Field(min_length=2, max_length=80)
    requested_value: str = Field(min_length=1, max_length=300)
    notes: str | None = Field(default=None, max_length=500)


class CorrectionReview(BaseModel):
    status: str = Field(pattern="^(approved|rejected)$")


class CorrectionRequest(BaseModel):
    id: str
    establishment_id: str
    establishment_name: str
    field_name: str
    field_label: str
    current_value: str | None = None
    requested_value: str
    notes: str | None = None
    status: str
    created_at: datetime
    reviewed_at: datetime | None = None


class OccupancyEntryCreate(BaseModel):
    week_start: date
    occupancy_segment: str = Field(default="general", pattern="^(general|camping|dormis)$")
    occupied_places: int = Field(ge=0)
    occupied_units: int = Field(ge=0)
    notes: str | None = None


class OccupancyEntry(OccupancyEntryCreate):
    id: str
    establishment_id: str
    establishment_name: str
    created_at: datetime
    updated_at: datetime


class EstablishmentSummary(BaseModel):
    id: str
    establishment_name: str
    whatsapp: str
    parcel_number: str | None = None
    accommodation_name: str | None = None
    address: str | None = None
    phone: str | None = None
    social_reason: str | None = None
    email: str | None = None
    category_number: int | None = None
    category_numbers: list[int] = Field(default_factory=list)
    accommodation_types: list[str] = Field(default_factory=list)
    habilitation_number: str | None = None
    nomenclature: str | None = None
    neighborhood: str | None = None
    units: int | None = None
    places: int | None = None
    accommodation_type: str | None = None
    registration_date: date | None = None
    commercial_closure_date: date | None = None
    temporary_leave_start: date | None = None
    temporary_leave_end: date | None = None
    temporary_leave_history: list[TemporaryLeavePeriod] = Field(default_factory=list)
    active_days: int | None = None
    responded_days: int = 0
    participation_percent: float | None = None
    response_count: int = 0
    last_response: date | None = None


class ComplianceStatus(BaseModel):
    establishment_id: str
    establishment_name: str
    whatsapp: str | None = None
    week_start: date
    completed: bool
    missing_fields: list[str]
    status: str


class StatsRow(BaseModel):
    label: str
    occupied_places: int
    occupied_units: int
    entries: int


class TypeStatsRow(BaseModel):
    accommodation_type: str
    establishments: int
    participant_establishments: int
    participation_percent: float
    expected_responses: int
    response_count: int
    missing_responses: int
    response_rate_percent: float
    occupied_places: int
    available_places: int
    respondent_available_places: int
    occupancy_rate_percent: float
    occupied_units: int
    available_units: int
    respondent_available_units: int
    unit_occupancy_percent: float


class StatsResponse(BaseModel):
    period: str
    year: int | None = None
    month: int | None = None
    week_start: date | None = None
    range_start: date | None = None
    range_end: date | None = None
    weeks: int = 1
    rows: list[StatsRow]
    type_rows: list[TypeStatsRow] = Field(default_factory=list)


class StatsAvailability(BaseModel):
    years: list[int]
    months_by_year: dict[str, list[int]]


class WhatsAppBulkRequest(BaseModel):
    establishment_ids: list[str] = Field(min_length=1, max_length=400)
    template_name: str | None = None
    language_code: str | None = None
    detail: str = Field(default="Sin detalle adicional.", max_length=800)
    period_start: date
    confirmed: bool = False


class WhatsAppSendResult(BaseModel):
    establishment_id: str
    establishment_name: str
    phone: str | None = None
    ok: bool
    message_id: str | None = None
    error: str | None = None


class WhatsAppBulkResponse(BaseModel):
    configured: bool
    attempted: int
    sent: int
    failed: int
    estimated_cost_ars: float
    audit_id: str | None = None
    results: list[WhatsAppSendResult]
