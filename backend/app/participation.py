"""Daily participation: dates of registration/leave are business dates, not import dates."""
from datetime import date, datetime, timedelta

TEMPORARY_LEAVES_START = date(2026, 3, 1)
PARTICIPATION_START = date(2026, 11, 1)


def as_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(value[:10]) if value else None


def archived_leave_before_update(previous, updated):
    start = as_date(previous.get("temporary_leave_start"))
    if not start or start == as_date(updated.get("temporary_leave_start")):
        return []
    end = as_date(previous.get("temporary_leave_end"))
    if not end:
        raise ValueError("Cerrá la baja temporal actual antes de reemplazarla")
    return [dict(start=start, end=end)]


def leave_periods(establishment):
    periods = list(establishment.get("temporary_leave_history") or [])
    if establishment.get("temporary_leave_start"):
        periods.append(dict(start=establishment["temporary_leave_start"], end=establishment.get("temporary_leave_end")))
    return periods


def active_on(establishment, day):
    registration = as_date(establishment.get("registration_date"))
    closure = as_date(establishment.get("commercial_closure_date"))
    on_leave = any(as_date(p["start"]) <= day and (not p.get("end") or day <= as_date(p["end"]))
                   for p in leave_periods(establishment))
    return bool((not registration or day >= registration)
                and (not closure or day < closure) and not on_leave)


def daily_participation(establishment, response_dates, today, range_start=None, range_end=None):
    registration = as_date(establishment.get("registration_date"))
    # Missing registration means active throughout the shared evaluation period.
    if not registration and not range_start:
        return dict(active_days=0, responded_days=0, participation_percent=None)
    start = max(registration or range_start, range_start or registration)
    end = min(today, range_end or today)
    active = {start + timedelta(days=i) for i in range(max(0, (end-start).days+1))
              if active_on(establishment, start + timedelta(days=i))}
    responded = {as_date(value) for value in response_dates} & active
    return dict(active_days=len(active), responded_days=len(responded),
                participation_percent=(100 * len(responded) / len(active)) if active else None)


def program_participation(establishment, response_dates, today, range_start=None, range_end=None):
    """Program policy: cumulative from November, or a later selected period."""
    start = max(PARTICIPATION_START, range_start or PARTICIPATION_START)
    # Earlier records stay intact; only the part from March onward is applicable.
    normalized = dict(establishment)
    normalized["temporary_leave_start"] = None
    normalized["temporary_leave_end"] = None
    normalized["temporary_leave_history"] = [
        dict(start=max(TEMPORARY_LEAVES_START, as_date(p["start"])), end=as_date(p.get("end")))
        for p in leave_periods(establishment)
        if not p.get("end") or as_date(p["end"]) >= TEMPORARY_LEAVES_START
    ]
    return daily_participation(normalized, response_dates, today, start, range_end)


def validate_activity_dates(data):
    for period in data.get("temporary_leave_history") or []:
        if not period.get("start") or not period.get("end"):
            raise ValueError("Una baja histórica requiere inicio y fin")
        if as_date(period["end"]) < as_date(period["start"]):
            raise ValueError("El fin de la baja histórica no puede ser anterior al inicio")
    registration = as_date(data.get("registration_date"))
    closure = as_date(data.get("commercial_closure_date"))
    start = as_date(data.get("temporary_leave_start"))
    end = as_date(data.get("temporary_leave_end"))
    if end and not start:
        raise ValueError("La baja temporal requiere fecha de inicio")
    if start and end and end < start:
        raise ValueError("El fin de la baja temporal no puede ser anterior al inicio")
    if registration and closure and closure < registration:
        raise ValueError("La baja comercial no puede ser anterior al alta")
