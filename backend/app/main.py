from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from .participation import program_participation as daily_participation
import hashlib
import hmac
import json
import logging

from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pymongo.errors import DuplicateKeyError

from .config import settings
from .auth import authenticate, session_user, token_digest
from .database import get_database
from .database import close_database, connect_database
from .repositories import (
    aggregate_stats,
    aggregate_type_stats,
    create_correction_request,
    create_establishment,
    create_whatsapp_send_audit,
    delete_entry,
    delete_establishment,
    ensure_indexes,
    find_admin_by_credentials,
    find_user,
    list_entries,
    list_entries_between,
    list_correction_requests,
    list_establishments,
    record_whatsapp_inbound_message,
    review_correction_request,
    seed_demo_data,
    serialize_user,
    stats_availability,
    update_establishment,
    upsert_occupancy_entry,
)
from .schemas import (
    ComplianceStatus,
    CorrectionRequest,
    CorrectionRequestCreate,
    CorrectionReview,
    EstablishmentCreate,
    EstablishmentSummary,
    EstablishmentUpdate,
    LoginRequest,
    LoginResponse,
    OccupancyEntry,
    OccupancyEntryCreate,
    StatsAvailability,
    StatsResponse,
    User,
    UserRole,
    WhatsAppBulkRequest,
    WhatsAppBulkResponse,
    WhatsAppSendResult,
)
from .whatsapp import send_template_message, whatsapp_configured

from .meetings import MeetingInput, save_meeting, serialize_meeting

logger = logging.getLogger(__name__)

app = FastAPI(title="Turismo API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup() -> None:
    await connect_database()
    await ensure_indexes()
    await get_database().auth_sessions.create_index("expires_at", expireAfterSeconds=0)
    await get_database().login_attempts.create_index("expires_at", expireAfterSeconds=0)
    # Import/demo routines are manual: do not overwrite data on startup.


@app.on_event("shutdown")
async def shutdown() -> None:
    await close_database()


async def get_current_user(authorization: str | None = Header(default=None), user_id: str | None = Query(default=None, alias="userId")) -> User:
    user = await session_user(authorization)
    if user_id and user_id != user["_id"]:
        raise HTTPException(403, "No puedes usar la identidad de otro usuario")
    return User(**serialize_user(user))


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


def require_stats_access(user: User = Depends(get_current_user)) -> User:
    if user.role not in {UserRole.ADMIN, UserRole.MARKETING}:
        raise HTTPException(status_code=403, detail="Stats access required")
    return user


def require_establishment_list_access(user: User = Depends(get_current_user)) -> User:
    if user.role not in {UserRole.ADMIN, UserRole.TOURISM}:
        raise HTTPException(status_code=403, detail="Establishment list access required")
    return user


@app.get("/tourism/meetings")
async def get_meetings(user: User = Depends(require_establishment_list_access)):
    rows = await get_database().meetings.find({}).sort([("date", -1), ("_id", 1)]).to_list(length=None)
    return [serialize_meeting(row) for row in rows]


@app.post("/tourism/meetings", status_code=201)
async def add_meeting(payload: MeetingInput, user: User = Depends(require_establishment_list_access)):
    return await save_meeting(get_database(), payload, user.id)


@app.put("/tourism/meetings/{meeting_id}")
async def edit_meeting(meeting_id: str, payload: MeetingInput, user: User = Depends(require_establishment_list_access)):
    return await save_meeting(get_database(), payload, user.id, meeting_id)


def establishment_summary(user: dict) -> EstablishmentSummary:
    return EstablishmentSummary(
        id=user["id"],
        establishment_name=user["establishment_name"] or user["display_name"],
        whatsapp=user["whatsapp"] or "",
        parcel_number=user["parcel_number"],
        accommodation_name=user["accommodation_name"],
        address=user["address"],
        phone=user["phone"],
        social_reason=user["social_reason"],
        email=user["email"],
        category_number=user["category_number"],
        category_numbers=user["category_numbers"],
        accommodation_types=user["accommodation_types"],
        habilitation_number=user["habilitation_number"],
        nomenclature=user["nomenclature"],
        neighborhood=user["neighborhood"],
        units=user["units"],
        places=user["places"],
        accommodation_type=user["accommodation_type"],
        registration_date=user.get("registration_date"),
        commercial_closure_date=user.get("commercial_closure_date"),
        active_days=user.get("active_days"),
        responded_days=user.get("responded_days", 0),
        participation_percent=user.get("participation_percent"),
        temporary_leave_start=user["temporary_leave_start"],
        temporary_leave_end=user["temporary_leave_end"],
        temporary_leave_history=user.get("temporary_leave_history", []),
        response_count=user["response_count"],
        last_response=user["last_response"],
    )


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


def verify_meta_signature(signature_header: str | None, body: bytes) -> bool:
    if not settings.meta_app_secret:
        logger.error("WhatsApp webhook signature check failed: META_APP_SECRET is not configured")
        return False
    if not signature_header or not signature_header.startswith("sha256="):
        logger.warning("WhatsApp webhook signature check failed: missing or invalid signature header")
        return False
    expected_signature = hmac.new(
        settings.meta_app_secret.encode("utf-8"),
        body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(signature_header, f"sha256={expected_signature}")


async def process_whatsapp_webhook_payload(payload: dict) -> None:
    if payload.get("object") != "whatsapp_business_account":
        logger.info("Ignored WhatsApp webhook with object=%s", payload.get("object"))
        return

    processed = 0
    duplicated = 0
    ignored = 0

    for entry in payload.get("entry", []):
        entry_id = entry.get("id")
        if settings.whatsapp_waba_id and entry_id != settings.whatsapp_waba_id:
            ignored += 1
            logger.info("Ignored WhatsApp webhook entry for unmatched WABA id=%s", entry_id)
            continue

        for change in entry.get("changes", []):
            if change.get("field") != "messages":
                ignored += 1
                continue

            value = change.get("value", {})
            for message in value.get("messages", []):
                message_id = message.get("id")
                sender = message.get("from")
                message_type = message.get("type")
                text_body = message.get("text", {}).get("body") if message_type == "text" else None
                if not message_id:
                    ignored += 1
                    continue

                inserted = await record_whatsapp_inbound_message(
                    {
                        "message_id": message_id,
                        "from": sender,
                        "type": message_type,
                        "text": text_body,
                        "waba_id": entry_id,
                        "phone_number_id": value.get("metadata", {}).get("phone_number_id"),
                        "raw_message": message,
                    }
                )
                if inserted:
                    processed += 1
                    logger.info(
                        "Processed WhatsApp inbound message id=%s from=%s type=%s",
                        message_id,
                        sender,
                        message_type,
                    )
                else:
                    duplicated += 1
                    logger.info("Ignored duplicate WhatsApp inbound message id=%s", message_id)

    logger.info(
        "WhatsApp webhook processing finished: processed=%s duplicated=%s ignored=%s",
        processed,
        duplicated,
        ignored,
    )


@app.get("/webhooks/whatsapp")
async def verify_whatsapp_webhook(request: Request) -> Response:
    mode = request.query_params.get("hub.mode")
    verify_token = request.query_params.get("hub.verify_token")
    challenge = request.query_params.get("hub.challenge")

    if mode == "subscribe" and verify_token == settings.whatsapp_verify_token and challenge is not None:
        logger.info("WhatsApp webhook verified")
        return Response(content=challenge, status_code=200, media_type="text/plain")

    logger.warning("WhatsApp webhook verification rejected")
    return Response(status_code=403)


@app.post("/webhooks/whatsapp")
async def receive_whatsapp_webhook(request: Request, background_tasks: BackgroundTasks) -> dict[str, str]:
    body = await request.body()
    signature = request.headers.get("X-Hub-Signature-256")
    if not verify_meta_signature(signature, body):
        raise HTTPException(status_code=403, detail="Invalid signature")

    try:
        payload = json.loads(body)
    except json.JSONDecodeError as exc:
        logger.warning("WhatsApp webhook rejected: invalid JSON body")
        raise HTTPException(status_code=400, detail="Invalid JSON") from exc

    if payload.get("object") == "whatsapp_business_account":
        background_tasks.add_task(process_whatsapp_webhook_payload, payload)
        logger.info("Accepted WhatsApp webhook payload")
    else:
        logger.info("Accepted but ignored non-WhatsApp webhook object=%s", payload.get("object"))

    return {"status": "received"}


@app.post("/auth/login", response_model=LoginResponse)
async def login(payload: LoginRequest) -> LoginResponse:
    merchant = payload.user_id is not None or payload.habilitation_number is not None
    if sum(value is not None for value in (payload.user_id, payload.habilitation_number, payload.username)) != 1:
        raise HTTPException(401, "Elegí un solo tipo de acceso: HC, ID o usuario del personal")
    identifier = (payload.user_id or payload.habilitation_number or payload.username or "").strip()
    if not identifier or (not merchant and not payload.password):
        raise HTTPException(401, "Completa las credenciales")
    user, token = await authenticate(identifier, payload.password, establishment=merchant, by_id=payload.user_id is not None)
    return LoginResponse(user=User(**serialize_user(user)), access_token=token)


@app.post("/auth/logout")
async def logout(authorization: str | None = Header(default=None), _: User = Depends(get_current_user)):
    await get_database().auth_sessions.delete_one({"_id": token_digest(authorization[7:])})
    return {"ok": True}


@app.get("/establishments", response_model=list[EstablishmentSummary])
async def establishments(user: User = Depends(require_establishment_list_access)) -> list[EstablishmentSummary]:
    sort_by_response_count = user.role == UserRole.TOURISM
    return [establishment_summary(item) for item in await list_establishments(sort_by_response_count)]


@app.post("/admin/establishments", response_model=EstablishmentSummary, status_code=201)
async def add_establishment(
    payload: EstablishmentCreate,
    _: User = Depends(require_admin),
) -> EstablishmentSummary:
    try:
        user = await create_establishment(payload)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="No se pudo crear el establecimiento por un conflicto de datos") from exc

    return establishment_summary(user)


@app.put("/admin/establishments/{establishment_id}", response_model=EstablishmentSummary)
async def edit_establishment(
    establishment_id: str,
    payload: EstablishmentUpdate,
    _: User = Depends(require_admin),
) -> EstablishmentSummary:
    try:
        user = await update_establishment(establishment_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not user:
        raise HTTPException(status_code=404, detail="Establishment not found")
    return establishment_summary(user)


@app.delete("/admin/establishments/{establishment_id}", status_code=204)
async def remove_establishment(
    establishment_id: str,
    _: User = Depends(require_admin),
) -> None:
    deleted = await delete_establishment(establishment_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Establishment not found")


@app.get("/establishments/{establishment_id}/entries", response_model=list[OccupancyEntry])
async def establishment_entries(
    establishment_id: str,
    user: User = Depends(get_current_user),
) -> list[OccupancyEntry]:
    if user.role != UserRole.ADMIN and user.id != establishment_id:
        raise HTTPException(status_code=403, detail="Cannot read another establishment")
    return [OccupancyEntry(**entry) for entry in await list_entries(establishment_id)]


@app.post("/establishments/{establishment_id}/entries", response_model=OccupancyEntry)
async def save_entry(
    establishment_id: str,
    payload: OccupancyEntryCreate,
    user: User = Depends(get_current_user),
) -> OccupancyEntry:
    if user.role != UserRole.ADMIN and user.id != establishment_id:
        raise HTTPException(status_code=403, detail="Cannot write another establishment")
    try:
        entry = await upsert_occupancy_entry(establishment_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return OccupancyEntry(**entry)


@app.delete("/establishments/{establishment_id}/entries/{week_start}", status_code=204)
async def remove_entry(
    establishment_id: str,
    week_start: date,
    occupancy_segment: str = Query("general", pattern="^(general|camping|dormis)$"),
    user: User = Depends(get_current_user),
) -> None:
    if user.role != UserRole.ADMIN and user.id != establishment_id:
        raise HTTPException(status_code=403, detail="Cannot delete another establishment entry")
    deleted = await delete_entry(establishment_id, week_start, occupancy_segment)
    if not deleted:
        raise HTTPException(status_code=404, detail="Entry not found")


@app.post("/establishments/{establishment_id}/correction-requests", response_model=CorrectionRequest, status_code=201)
async def request_correction(
    establishment_id: str,
    payload: CorrectionRequestCreate,
    user: User = Depends(get_current_user),
) -> CorrectionRequest:
    if user.role != UserRole.ESTABLISHMENT or user.id != establishment_id:
        raise HTTPException(status_code=403, detail="Cannot request corrections for another establishment")
    try:
        request = await create_correction_request(establishment_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return CorrectionRequest(**request)


@app.get("/admin/correction-requests", response_model=list[CorrectionRequest])
async def correction_requests(
    status: str | None = Query(None, pattern="^(pending|approved|rejected)$"),
    _: User = Depends(require_admin),
) -> list[CorrectionRequest]:
    return [CorrectionRequest(**request) for request in await list_correction_requests(status)]


@app.post("/admin/correction-requests/{request_id}/review", response_model=CorrectionRequest)
async def review_correction(
    request_id: str,
    payload: CorrectionReview,
    _: User = Depends(require_admin),
) -> CorrectionRequest:
    try:
        request = await review_correction_request(request_id, payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not request:
        raise HTTPException(status_code=404, detail="Correction request not found")
    return CorrectionRequest(**request)


@app.get("/admin/compliance", response_model=list[ComplianceStatus])
async def compliance(
    week_start: date,
    compliance_period: str = Query("week", pattern="^(week|fortnight|month)$"),
    _: User = Depends(require_admin),
) -> list[ComplianceStatus]:
    return await build_compliance_statuses(week_start, compliance_period)


def compliance_range(week_start: date, compliance_period: str) -> tuple[date, date]:
    if compliance_period == "month":
        start = date(week_start.year, week_start.month, 1)
        if week_start.month == 12:
            end = date(week_start.year + 1, 1, 1)
        else:
            end = date(week_start.year, week_start.month + 1, 1)
        return start, end
    if compliance_period == "fortnight":
        if week_start.day <= 15:
            return date(week_start.year, week_start.month, 1), date(week_start.year, week_start.month, 16)
        if week_start.month == 12:
            return date(week_start.year, 12, 16), date(week_start.year + 1, 1, 1)
        return date(week_start.year, week_start.month, 16), date(week_start.year, week_start.month + 1, 1)
    return week_start, week_start + timedelta(days=7)


async def build_compliance_statuses(week_start: date, compliance_period: str = "week") -> list[ComplianceStatus]:
    start, end = compliance_range(week_start, compliance_period)
    statuses: list[ComplianceStatus] = []
    for establishment in await list_establishments():
        entries = await list_entries_between(establishment["id"], start, end)
        daily = daily_participation(
            establishment, [entry["week_start"] for entry in entries],
            datetime.now(ZoneInfo("America/Argentina/Salta")).date(), start, end - timedelta(days=1),
        )
        missing_fields = (["registration_date"] if daily["active_days"] is None else
                          ["period_entries"] if daily["responded_days"] < daily["active_days"] else [])
        completed = not missing_fields
        statuses.append(
            ComplianceStatus(
                establishment_id=establishment["id"],
                establishment_name=establishment["establishment_name"] or establishment["display_name"],
                whatsapp=establishment["whatsapp"],
                week_start=start,
                completed=completed,
                missing_fields=missing_fields,
                status="complete" if completed else "missing",
            )
        )
    return statuses


@app.get("/admin/stats", response_model=StatsResponse)
async def stats(
    period: str = Query("monthly", pattern="^(establishment|yearly|monthly|weekend|range)$"),
    year: int | None = None,
    month: int | None = Query(None, ge=1, le=12),
    week_start: date | None = None,
    range_start: date | None = None,
    range_end: date | None = None,
    _: User = Depends(require_stats_access),
) -> StatsResponse:
    rows = await aggregate_stats(period, year, month, week_start, range_start, range_end)
    type_rows, weeks = await aggregate_type_stats(period, year, month, week_start, range_start, range_end)
    return StatsResponse(
        period=period,
        year=year,
        month=month,
        week_start=week_start,
        range_start=range_start,
        range_end=range_end,
        weeks=weeks,
        rows=rows,
        type_rows=type_rows,
    )


@app.get("/admin/stats/availability", response_model=StatsAvailability)
async def stats_period_availability(_: User = Depends(require_stats_access)) -> StatsAvailability:
    return StatsAvailability(**await stats_availability())


@app.post("/admin/whatsapp/bulk", response_model=WhatsAppBulkResponse)
async def send_bulk_whatsapp(
    payload: WhatsAppBulkRequest,
    user: User = Depends(require_admin),
) -> WhatsAppBulkResponse:
    template_name = payload.template_name or settings.whatsapp_template_name
    if template_name not in settings.allowed_whatsapp_templates:
        raise HTTPException(status_code=400, detail="WhatsApp template is not allowed")
    if not payload.confirmed:
        raise HTTPException(status_code=400, detail="Bulk WhatsApp send must be confirmed")

    estimated_cost_ars = round(len(payload.establishment_ids) * settings.whatsapp_utility_message_cost_ars, 2)

    if not whatsapp_configured():
        audit_id = await create_whatsapp_send_audit(
            {
                "user_id": user.id,
                "template_name": template_name,
                "period_start": payload.period_start.isoformat(),
                "target_count": len(payload.establishment_ids),
                "estimated_cost_ars": estimated_cost_ars,
                "configured": False,
                "sent": 0,
                "failed": len(payload.establishment_ids),
                "results": [],
            }
        )
        return WhatsAppBulkResponse(
            configured=False,
            attempted=0,
            sent=0,
            failed=len(payload.establishment_ids),
            estimated_cost_ars=estimated_cost_ars,
            audit_id=audit_id,
            results=[
                WhatsAppSendResult(
                    establishment_id=establishment_id,
                    establishment_name="",
                    ok=False,
                    error="WhatsApp API is not configured",
                )
                for establishment_id in payload.establishment_ids
            ],
        )

    establishments_by_id = {
        item["id"]: item
        for item in await list_establishments()
        if item["id"] in set(payload.establishment_ids)
    }
    results: list[WhatsAppSendResult] = []
    for establishment_id in payload.establishment_ids:
        establishment = establishments_by_id.get(establishment_id)
        if not establishment:
            results.append(
                WhatsAppSendResult(
                    establishment_id=establishment_id,
                    establishment_name="",
                    ok=False,
                    error="Establishment not found",
                )
            )
            continue

        establishment_name = establishment["accommodation_name"] or establishment["establishment_name"] or establishment["display_name"]
        phone = establishment["phone"] or establishment["whatsapp"]
        try:
            response = await send_template_message(
                phone=phone,
                establishment_name=establishment_name,
                period_start=payload.period_start.isoformat(),
                detail=payload.detail,
                template_name=template_name,
                language_code=payload.language_code,
            )
            message_id = None
            messages = response.get("messages") if isinstance(response, dict) else None
            if messages and isinstance(messages, list):
                message_id = messages[0].get("id")
            results.append(
                WhatsAppSendResult(
                    establishment_id=establishment_id,
                    establishment_name=establishment_name,
                    phone=phone,
                    ok=True,
                    message_id=message_id,
                )
            )
        except Exception as exc:  # Meta returns useful per-recipient errors.
            results.append(
                WhatsAppSendResult(
                    establishment_id=establishment_id,
                    establishment_name=establishment_name,
                    phone=phone,
                    ok=False,
                    error=str(exc),
                )
            )

    sent = sum(1 for result in results if result.ok)
    failed = len(results) - sent
    audit_id = await create_whatsapp_send_audit(
        {
            "user_id": user.id,
            "template_name": template_name,
            "period_start": payload.period_start.isoformat(),
            "target_count": len(payload.establishment_ids),
            "estimated_cost_ars": estimated_cost_ars,
            "configured": True,
            "sent": sent,
            "failed": failed,
            "results": [result.model_dump() for result in results],
        }
    )
    return WhatsAppBulkResponse(
        configured=True,
        attempted=len(results),
        sent=sent,
        failed=failed,
        estimated_cost_ars=estimated_cost_ars,
        audit_id=audit_id,
        results=results,
    )
