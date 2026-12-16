"use client";
import { FormEvent, useState } from "react";
import { api, EstablishmentSummary, Meeting, MeetingPayload } from "../lib/api";

export function meetingAttendance(meetings: Meeting[], id: string) {
  const count = meetings.filter(meeting => meeting.attendee_ids.includes(id)).length;
  return { count, total: meetings.length, percent: meetings.length ? count / meetings.length * 100 : 0 };
}

export function MeetingEditor({ meetings, establishments, onSaved }: { meetings: Meeting[]; establishments: EstablishmentSummary[]; onSaved: (meeting: Meeting) => void }) {
  const [editing, setEditing] = useState<Meeting | null>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [attendees, setAttendees] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  function edit(meeting?: Meeting) {
    setEditing(meeting ?? null); setTitle(meeting?.title ?? ""); setDate(meeting?.date ?? "");
    setAttendees(meeting?.attendee_ids ?? []); setSearch(""); setMessage(""); setOpen(true);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim() || !date) return;
    setBusy(true); setMessage("");
    try {
      const payload: MeetingPayload = { title: title.trim(), date, attendee_ids: attendees, revision: editing?.revision ?? 0 };
      const saved = await api.saveMeeting(payload, editing?.id);
      onSaved(saved); setOpen(false); setMessage("Reunión y asistencias guardadas.");
    } catch { setMessage("No se pudo guardar. Revisá la fecha y los datos. Si otra persona editó esta reunión, actualizá el listado y volvé a abrirla; tus datos siguen en el formulario."); }
    finally { setBusy(false); }
  }
  const visible = establishments.filter(item => [item.accommodation_name, item.establishment_name, item.habilitation_number].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  return <section className="panel meetings-panel">
    <div className="panel-header"><h2>Reuniones y asistencias</h2><button type="button" className="secondary-button" disabled={busy} onClick={() => edit()}>Registrar reunión</button></div>
    <p>Marcá cada alojamiento que asistió, una sola vez por reunión. El porcentaje usa todas las reuniones registradas: asistencias ÷ reuniones × 100. No descuenta bajas ni reuniones anteriores al alta del alojamiento.</p>
    {message && <p role="status">{message}</p>}
    {open && <form onSubmit={save} className="meeting-form">
      <h3>{editing ? "Editar reunión y asistentes" : "Nueva reunión"}</h3>
      <fieldset disabled={busy}>
        <label>Nombre o tema<input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label>Fecha de la reunión realizada<input type="date" required value={date} onChange={event => setDate(event.target.value)} /></label>
        <label>Buscar alojamiento o habilitación<input value={search} onChange={event => setSearch(event.target.value)} /></label>
        <p>{attendees.length} alojamientos marcados como asistentes. Los no marcados se registran sin asistencia.</p>
        <div className="meeting-attendees">{visible.map(item => <label key={item.id}><input type="checkbox" checked={attendees.includes(item.id)} onChange={event => setAttendees(current => event.target.checked ? [...current, item.id] : current.filter(id => id !== item.id))} />{item.accommodation_name ?? item.establishment_name} · Habilitación {item.habilitation_number || "Sin informar"}</label>)}</div>
        <button className="primary-button" type="submit">{busy ? "Guardando…" : "Guardar reunión y asistencias"}</button>
        <button className="secondary-button" type="button" onClick={() => setOpen(false)}>Cancelar</button>
      </fieldset>
    </form>}
    <details><summary>Historial: {meetings.length} reuniones registradas</summary>
      {meetings.length === 0 && <p>Todavía no hay reuniones registradas.</p>}
      {[...meetings].sort((a,b) => b.date.localeCompare(a.date)).map(meeting => <article className="meeting-history" key={meeting.id}>
        <strong>{meeting.date.split("-").reverse().join("/")} · {meeting.title}</strong>
        <p>{meeting.attendee_ids.length} alojamientos asistentes</p>
        <details><summary>Ver asistentes</summary><ul>{meeting.attendee_ids.map(id => <li key={id}>{establishments.find(item => item.id === id)?.establishment_name ?? "Alojamiento ya no disponible en el listado"}</li>)}</ul></details>
        <button className="secondary-button" type="button" disabled={busy} onClick={() => edit(meeting)}>Editar asistentes o datos</button>
      </article>)}
    </details>
  </section>;
}
