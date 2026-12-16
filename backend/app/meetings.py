"""Meeting records: staff-only, explicit attendees, revision-safe edits."""
from datetime import date, datetime, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator

class MeetingInput(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    date: date
    attendee_ids: list[str] = Field(default_factory=list, max_length=10000)
    revision: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def validate_meeting(self):
        self.title = self.title.strip()
        if not self.title:
            raise ValueError("Ingresá el nombre de la reunión")
        if self.date > datetime.now(ZoneInfo("America/Argentina/Salta")).date():
            raise ValueError("Solo se registra asistencia a reuniones ya realizadas")
        self.attendee_ids = sorted(set(self.attendee_ids))
        return self

def serialize_meeting(row):
    return {"id": row["_id"], "title": row["title"], "date": row["date"], "attendee_ids": row["attendee_ids"], "revision": row["revision"]}

async def save_meeting(db, payload, actor_id, meeting_id=None):
    ids = payload.attendee_ids
    if ids:
        count = await db.users.count_documents({"_id": {"$in": ids}, "role": "establishment"})
        if count != len(ids):
            raise HTTPException(422, "Hay alojamientos inválidos en la asistencia")
    data = {"title": payload.title, "date": payload.date.isoformat(), "attendee_ids": ids, "updated_by": actor_id, "updated_at": datetime.now(timezone.utc)}
    if meeting_id is None:
        row = {"_id": uuid4().hex, **data, "revision": 1, "history": [], "created_by": actor_id}
        await db.meetings.insert_one(row)
    else:
        previous = await db.meetings.find_one({"_id": meeting_id})
        if not previous:
            raise HTTPException(404, "Reunión no encontrada")
        row = await db.meetings.find_one_and_update(
            {"_id": meeting_id, "revision": payload.revision},
            {"$set": data, "$inc": {"revision": 1}, "$push": {"history": {k: v for k, v in previous.items() if k != "history"}}},
            return_document=True,
        )
        if not row:
            raise HTTPException(409, "Otra persona modificó la reunión. Actualizá antes de guardar.")
    return serialize_meeting(row)
