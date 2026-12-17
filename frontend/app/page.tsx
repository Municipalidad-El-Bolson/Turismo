"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { MeetingEditor, meetingAttendance } from "./meetings";
import type { Meeting } from "../lib/api";
import {
  ArrowLeft,
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  Copy,
  ClipboardList,
  Download,
  Pencil,
  Trash2,
  LogIn,
  MessageSquareText,
  Plus,
  LogOut,
  MessageCircle,
  Save,
  Search,
  Users,
  X,
} from "lucide-react";
import {
  Compliance,
  CorrectionRequest,
  CorrectionRequestPayload,
  Entry,
  EstablishmentSummary,
  EstablishmentPayload,
  StatsAvailability,
  StatsResponse,
  TypeStatsRow,
  User,
  api,
} from "../lib/api";

function mondayOf(date: Date) {
  const copy = new Date(date);
  const day = copy.getDay();
  const diff = copy.getDate() - day + (day === 0 ? -6 : 1);
  copy.setDate(diff);
  return copy.toISOString().slice(0, 10);
}

const currentWeek = mondayOf(new Date());
const todayDate = formatDateInput(new Date());

function parseDateInput(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function calendarDaysFor(value: string) {
  const selected = parseDateInput(value);
  const firstDay = new Date(selected.getFullYear(), selected.getMonth(), 1);
  const lastDay = new Date(selected.getFullYear(), selected.getMonth() + 1, 0);
  const leadingBlanks = (firstDay.getDay() + 6) % 7;
  const days: Array<string | null> = Array.from({ length: leadingBlanks }, () => null);
  for (let day = 1; day <= lastDay.getDate(); day += 1) {
    days.push(formatDateInput(new Date(selected.getFullYear(), selected.getMonth(), day)));
  }
  return days;
}

const missingFieldLabels: Record<string, string> = {
  occupied_places: "plazas ocupadas",
  occupied_units: "unidades ocupadas",
  period_entries: "días activos sin responder",
  registration_date: "fecha de alta",
};

const accommodationTypes = [
  "Hoteles / hosterias",
  "Apart / cabanas",
  "B&B / hospedajes",
  "Hostels",
  "Campings / dormis",
  "Otros",
];

const chartColors = ["#2457a6", "#d64d3b", "#e3a519", "#1f7a4d", "#e86f2d", "#55606f"];

type OccupancySegment = "general" | "camping" | "dormis";

const occupancySegmentLabels: Record<OccupancySegment, string> = {
  general: "General",
  camping: "Camping",
  dormis: "Dormis",
};

const monthOptions = [
  { value: 1, label: "Enero" },
  { value: 2, label: "Febrero" },
  { value: 3, label: "Marzo" },
  { value: 4, label: "Abril" },
  { value: 5, label: "Mayo" },
  { value: 6, label: "Junio" },
  { value: 7, label: "Julio" },
  { value: 8, label: "Agosto" },
  { value: 9, label: "Septiembre" },
  { value: 10, label: "Octubre" },
  { value: 11, label: "Noviembre" },
  { value: 12, label: "Diciembre" },
];

function yearOptions(availability: StatsAvailability) {
  const currentYear = new Date().getFullYear();
  const years = new Set([
    ...Array.from({ length: 8 }, (_, index) => currentYear - 5 + index),
    ...availability.years,
  ]);
  return Array.from(years).sort((a, b) => a - b);
}

function hasYearData(availability: StatsAvailability, year: number) {
  return availability.years.includes(year);
}

function hasMonthData(availability: StatsAvailability, year: number, month: number) {
  return (availability.months_by_year[String(year)] ?? []).includes(month);
}

function latestAvailablePeriod(availability: StatsAvailability) {
  const latestYear = [...availability.years].sort((a, b) => b - a)[0];
  if (!latestYear) return null;
  const latestMonth = [...(availability.months_by_year[String(latestYear)] ?? [])].sort((a, b) => b - a)[0];
  return { year: latestYear, month: latestMonth ?? 1 };
}

function formatMissingFields(fields: string[]) {
  return fields.map((field) => missingFieldLabels[field] ?? field).join(", ");
}

function LogoMark(props: { className?: string; src?: string }) {
  return (
    <img
      className={props.className ?? "brand-logo"}
      src={props.src ?? "/el-bolson-logo-dark.png"}
      alt="Turismo El Bolson"
    />
  );
}

function normalizeWhatsAppPhone(phone?: string) {
  if (!phone) return "";
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  if (digits.startsWith("0")) {
    digits = digits.replace(/^0+/, "");
  }
  if (digits.startsWith("54")) {
    return digits;
  }
  return digits ? `54${digits}` : "";
}

const communicationTemplates = [
  { value: "load_reminder", label: "Recordatorio de carga" },
  { value: "missing_data", label: "Falta completar datos" },
  { value: "admin_notice", label: "Aviso administrativo" },
  { value: "custom", label: "Mensaje personalizado" },
];

const whatsappApiTemplateNames: Record<string, string> = {
  load_reminder: "recordatorio_carga",
  missing_data: "carga_incompleta",
  admin_notice: "aviso_administrativo",
};

const whatsappApiEstimatedCostArs = 37.68;

function buildAssistedMessage(template: string, establishmentName: string, detail: string, periodStart: string) {
  const cleanDetail = detail.trim() || "Sin detalle adicional.";

  if (template === "missing_data") {
    return (
      `Hola, ${establishmentName}. Desde Turismo te informamos que tu carga del periodo iniciado el ${periodStart} quedo incompleta.\n\n` +
      `Detalle: ${cleanDetail}\n\n` +
      "Por favor, revisa la informacion cargada para completar el registro.\n\nMuchas gracias."
    );
  }

  if (template === "admin_notice") {
    return (
      `Hola, ${establishmentName}. Desde Turismo necesitamos comunicarnos por una consulta administrativa vinculada al establecimiento.\n\n` +
      `Detalle: ${cleanDetail}\n\n` +
      "Por favor, responde este mensaje cuando puedas.\n\nMuchas gracias."
    );
  }

  if (template === "custom") {
    return cleanDetail;
  }

  return (
    `Hola, ${establishmentName}. Te recordamos cargar la informacion de ocupacion correspondiente al periodo iniciado el ${periodStart} en el sistema de Turismo.\n\n` +
    `Detalle: ${cleanDetail}\n\nMuchas gracias.`
  );
}

function buildGroupAssistedMessage(template: string, detail: string, periodStart: string) {
  const cleanDetail = detail.trim() || "Sin detalle adicional.";

  if (template === "missing_data") {
    return (
      `Hola. Desde Turismo les informamos que hay cargas del periodo iniciado el ${periodStart} pendientes o incompletas.\n\n` +
      `Detalle: ${cleanDetail}\n\n` +
      "Por favor, revisen la informacion cargada para completar el registro.\n\nMuchas gracias."
    );
  }

  if (template === "admin_notice") {
    return (
      "Hola. Desde Turismo necesitamos compartir una consulta administrativa vinculada a los establecimientos.\n\n" +
      `Detalle: ${cleanDetail}\n\n` +
      "Por favor, respondan este mensaje cuando puedan.\n\nMuchas gracias."
    );
  }

  if (template === "custom") {
    return cleanDetail;
  }

  return (
    `Hola. Desde Turismo les recordamos cargar la informacion de ocupacion correspondiente al periodo iniciado el ${periodStart}.\n\n` +
    `Detalle: ${cleanDetail}\n\nMuchas gracias.`
  );
}

function buildWhatsAppDeepLink(phone: string | undefined, message: string) {
  const normalizedPhone = normalizeWhatsAppPhone(phone);
  if (!normalizedPhone) return "";
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}

function formatMoneyArs(value: number) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(value);
}

function panelTitle(user: User) {
  if (user.role === "admin") return "Panel admin";
  if (user.role === "tourism") return "Panel turismo";
  if (user.role === "marketing") return "Panel marketing";
  return user.establishment_name ?? user.display_name;
}

function occupancySegmentFor(establishment?: User | EstablishmentSummary | null): OccupancySegment {
  if (!establishment) return "general";
  const text = [
    establishment.accommodation_type,
    ...(establishment.accommodation_types ?? []),
    establishment.establishment_name,
    establishment.accommodation_name,
  ].filter(Boolean).join(" ").toLowerCase();
  return text.includes("camping") || text.includes("dormi") || establishment.category_numbers?.includes(6) || establishment.category_number === 6
    ? "camping"
    : "general";
}

function hasCampingDormisOptions(establishment?: User | EstablishmentSummary | null) {
  return occupancySegmentFor(establishment) !== "general";
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [compliance, setCompliance] = useState<Compliance[]>([]);
  const [stats, setStats] = useState<StatsResponse>({ period: "monthly", weeks: 0, rows: [], type_rows: [] });
  const [statsAvailability, setStatsAvailability] = useState<StatsAvailability>({ years: [], months_by_year: {} });
  const [establishments, setEstablishments] = useState<EstablishmentSummary[]>([]);
  const [correctionRequests, setCorrectionRequests] = useState<CorrectionRequest[]>([]);
  const [lastCreatedId, setLastCreatedId] = useState("");
  const [agencyLogin, setAgencyLogin] = useState(false);
  const [loginMethod, setLoginMethod] = useState<"hc" | "id">("hc");
  const [loginId, setLoginId] = useState("");
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [selectedProfile, setSelectedProfile] = useState<EstablishmentSummary | null>(null);
  const [selectedProfileEntries, setSelectedProfileEntries] = useState<Entry[]>([]);
  const [weekStart, setWeekStart] = useState(currentWeek);
  const [occupancySegment, setOccupancySegment] = useState<OccupancySegment>("general");
  const [occupiedPlaces, setOccupiedPlaces] = useState<number | "">("");
  const [occupiedUnits, setOccupiedUnits] = useState<number | "">("");
  const [notes, setNotes] = useState("");
  const [period, setPeriod] = useState("monthly");
  const [compliancePeriod, setCompliancePeriod] = useState("week");
  const [statsYear, setStatsYear] = useState(new Date().getFullYear());
  const [statsMonth, setStatsMonth] = useState(new Date().getMonth() + 1);
  const [statsWeekStart, setStatsWeekStart] = useState(currentWeek);
  const [statsRangeStart, setStatsRangeStart] = useState(currentWeek);
  const [statsRangeEnd, setStatsRangeEnd] = useState(todayDate);
  const [message, setMessage] = useState("");

  const isAdmin = user?.role === "admin";
  const isTourism = user?.role === "tourism";
  const isMarketing = user?.role === "marketing";
  const canViewStats = isAdmin || isMarketing;
  const ownEntries = useMemo(
    () => entries.filter((entry) => !user || entry.establishment_id === user.id),
    [entries, user],
  );

  async function login(userId: string) {
    const cleanUserId = userId.trim();
    if (!cleanUserId) {
      setLoginError("Ingresá tu HC o tu ID, según la opción elegida.");
      setMessage("Elegí HC o ID y completá el número correspondiente.");
      return;
    }

    try {
      const response = await api.login(cleanUserId, loginMethod);
      setLoginError("");
      api.setToken(response.access_token);
      setAdminPassword("");
      setUser(response.user);
      setMessage("Conectado al backend.");
      if (response.user.role === "establishment") {
        setOccupancySegment(occupancySegmentFor(response.user));
        setEntries(await api.entries(response.user.id, response.user.id));
      }
      if (response.user.role === "admin") {
        await loadAdminData(response.user.id);
      }
      if (response.user.role === "tourism") {
        await loadTourismData(response.user.id);
      }
      if (response.user.role === "marketing") {
        await loadStatsData(response.user.id);
      }
    } catch {
      setUser(null); setLoginError("No se pudo ingresar. Revisá el tipo de acceso y el número. Si tu HC es compartida, elegí ID y usá tu ID anterior.");
    }
  }

  async function loginAdmin() {
    if (!adminUsername.trim() || !adminPassword.trim()) {
      setLoginError("Completa usuario y contrasena para ingresar.");
      setMessage("Ingresa usuario y contrasena de admin.");
      return;
    }

    try {
      const response = await api.adminLogin(adminUsername.trim(), adminPassword.trim());
      setLoginError("");
      api.setToken(response.access_token);
      setAdminPassword("");
      setUser(response.user);
      setMessage("Conectado al backend.");
      if (response.user.role === "admin") {
        await loadAdminData(response.user.id);
      }
      if (response.user.role === "tourism") {
        await loadTourismData(response.user.id);
      }
      if (response.user.role === "marketing") {
        await loadStatsData(response.user.id);
      }
    } catch {
      setUser(null); setLoginError("No se pudo ingresar. Revisa las credenciales y la conexión.");
    }
  }

  async function saveEntry(edited?: Entry) {
    if (!user) return false;
    if (!edited && (occupiedPlaces === "" || occupiedUnits === "")) { setMessage("Completá plazas y unidades; ingresá 0 si no hubo ocupación."); return false; }
    const payload = edited ? {
      week_start: edited.week_start,
      occupancy_segment: edited.occupancy_segment ?? "general",
      occupied_places: edited.occupied_places,
      occupied_units: edited.occupied_units,
      notes: edited.notes ?? "",
    } : {
      week_start: weekStart,
      occupancy_segment: occupancySegment,
      occupied_places: Number(occupiedPlaces),
      occupied_units: Number(occupiedUnits),
      notes,
    };

    try {
      const saved = await api.saveEntry(user.id, user.id, payload);
      setEntries((current) => [
        saved,
        ...current.filter((entry) =>
          entry.week_start !== saved.week_start || (entry.occupancy_segment ?? "general") !== (saved.occupancy_segment ?? "general"),
        ),
      ]);
      setMessage("Carga guardada.");
      return true;
    } catch {
      setMessage("No se pudo guardar la carga. Los datos no se guardaron.");
      return false;
    }
  }

  async function deleteEntry(weekStartToDelete: string, segmentToDelete: OccupancySegment = "general") {
    if (!user) return;
    try {
      await api.deleteEntry(user.id, user.id, weekStartToDelete, segmentToDelete);
      setEntries((current) => current.filter((entry) => entry.week_start !== weekStartToDelete || (entry.occupancy_segment ?? "general") !== segmentToDelete));
      setMessage("Carga eliminada.");
    } catch {
      setMessage("No se pudo eliminar la carga.");
    }
  }

  async function loadAdminData(userId = user?.id ?? "meb-admin") {
    try {
      const statsAvailabilityResponse = await api.statsAvailability(userId);
      const { nextStatsYear, nextStatsMonth } = resolveAvailableStatsPeriod(statsAvailabilityResponse);

      const [complianceResponse, statsResponse, establishmentsResponse, correctionRequestsResponse] = await Promise.all([
        api.compliance(userId, weekStart, compliancePeriod),
        api.stats(userId, period, nextStatsYear, nextStatsMonth, statsWeekStart, statsRangeStart, statsRangeEnd),
        api.establishments(userId),
        api.correctionRequests(userId),
      ]);
      setCompliance(complianceResponse);
      setStats(statsResponse);
      setEstablishments(establishmentsResponse);
      setCorrectionRequests(correctionRequestsResponse);
      setStatsAvailability(statsAvailabilityResponse);
      if (nextStatsYear !== statsYear) setStatsYear(nextStatsYear);
      if (nextStatsMonth !== statsMonth) setStatsMonth(nextStatsMonth);
      setMessage("Panel admin actualizado.");
    } catch {
      setCompliance([]); setEstablishments([]); setCorrectionRequests([]); setStats({ period, weeks: 0, rows: [], type_rows: [] }); setMessage("No se pudo cargar el panel.");
    }
  }

  function resolveAvailableStatsPeriod(availability: StatsAvailability) {
    const fallbackPeriod = latestAvailablePeriod(availability);
    const nextStatsYear =
      (period === "yearly" || period === "monthly") && !hasYearData(availability, statsYear)
        ? fallbackPeriod?.year ?? statsYear
        : statsYear;
    const availableMonthsForYear = availability.months_by_year[String(nextStatsYear)] ?? [];
    const nextStatsMonth =
      period === "monthly" && !hasMonthData(availability, nextStatsYear, statsMonth)
        ? fallbackPeriod?.year === nextStatsYear
          ? fallbackPeriod.month
          : [...availableMonthsForYear].sort((a, b) => b - a)[0] ?? statsMonth
        : statsMonth;

    return { nextStatsYear, nextStatsMonth };
  }

  async function loadStatsData(userId = user?.id ?? "meb-admin") {
    try {
      const statsAvailabilityResponse = await api.statsAvailability(userId);
      const { nextStatsYear, nextStatsMonth } = resolveAvailableStatsPeriod(statsAvailabilityResponse);
      const statsResponse = await api.stats(
        userId,
        period,
        nextStatsYear,
        nextStatsMonth,
        statsWeekStart,
        statsRangeStart,
        statsRangeEnd,
      );
      setStats(statsResponse);
      setStatsAvailability(statsAvailabilityResponse);
      if (nextStatsYear !== statsYear) setStatsYear(nextStatsYear);
      if (nextStatsMonth !== statsMonth) setStatsMonth(nextStatsMonth);
      setMessage("Estadisticas actualizadas.");
    } catch {
      setStats({ period, weeks: 0, rows: [], type_rows: [] }); setStatsAvailability({ years: [], months_by_year: {} }); setMessage("No se pudieron cargar las estadísticas.");
    }
  }

  async function loadComplianceData(userId = user?.id ?? "meb-admin") {
    try {
      const complianceResponse = await api.compliance(userId, weekStart, compliancePeriod);
      setCompliance(complianceResponse);
      setMessage("Cumplimiento actualizado.");
    } catch {
      setCompliance([]); setMessage("No se pudo cargar el cumplimiento.");
    }
  }

  async function loadCorrectionRequests(userId = user?.id ?? "meb-admin") {
    try {
      setCorrectionRequests(await api.correctionRequests(userId));
      setMessage("Solicitudes de correccion actualizadas.");
    } catch {
      setCorrectionRequests([]);
      setMessage("No se pudieron cargar las solicitudes de correccion.");
    }
  }

  async function createCorrectionRequest(payload: CorrectionRequestPayload) {
    if (!user) return;
    try {
      await api.createCorrectionRequest(user.id, user.id, payload);
      setMessage("Alerta de correccion enviada. Queda pendiente de autorizacion.");
    } catch {
      setMessage("No se pudo enviar la alerta de correccion.");
    }
  }

  async function reviewCorrectionRequest(requestId: string, status: "approved" | "rejected") {
    if (!user) return;
    try {
      const reviewed = await api.reviewCorrectionRequest(user.id, requestId, status);
      setCorrectionRequests((current) => current.filter((request) => request.id !== reviewed.id));
      setMessage(status === "approved" ? "Correccion aprobada y aplicada." : "Correccion rechazada.");
      await loadAdminData(user.id);
    } catch {
      setMessage("No se pudo revisar la solicitud de correccion.");
    }
  }

  async function loadTourismData(userId = user?.id ?? "meb-turismo") {
    try {
      const establishmentsResponse = await api.establishments(userId);
      setEstablishments(establishmentsResponse);
      setMessage("Listado de turismo actualizado.");
    } catch {
      setEstablishments([]); setMessage("No se pudo cargar el listado.");
    }
  }

  async function createEstablishment(payload: EstablishmentPayload) {
    if (!user) return;
    try {
      const created = await api.createEstablishment(user.id, payload);
      setLastCreatedId(created.habilitation_number ?? "");
      setEstablishments((current) => [...current, created].sort((a, b) =>
        a.establishment_name.localeCompare(b.establishment_name),
      ));
      await loadAdminData(user.id);
      setLastCreatedId(created.habilitation_number ?? "");
      setMessage(`Establecimiento creado. Habilitación de acceso: ${created.habilitation_number || "pendiente de informar"}`);
    } catch {
      setMessage("No se pudo crear el establecimiento. Revisá los datos y que la API esté activa.");
    }
  }

  async function updateEstablishment(establishmentId: string, payload: EstablishmentPayload) {
    if (!user) return;
    try {
      const updated = await api.updateEstablishment(user.id, establishmentId, payload);
      setEstablishments((current) => current.map((item) => item.id === establishmentId ? updated : item));
      setSelectedProfile(updated);
      setMessage("Establecimiento actualizado.");
      await loadAdminData(user.id);
      setSelectedProfile(updated);
    } catch {
      setMessage("No se pudo actualizar el establecimiento.");
    }
  }

  async function deleteEstablishment(establishmentId: string) {
    if (!user) return;
    const confirmed = window.confirm("Esto elimina el establecimiento y todas sus cargas. ¿Continuar?");
    if (!confirmed) return;
    try {
      await api.deleteEstablishment(user.id, establishmentId);
      setEstablishments((current) => current.filter((item) => item.id !== establishmentId));
      setSelectedProfile(null);
      setSelectedProfileEntries([]);
      setMessage("Establecimiento eliminado.");
      await loadAdminData(user.id);
    } catch {
      setMessage("No se pudo eliminar el establecimiento.");
    }
  }

  async function openEstablishmentProfile(establishment: EstablishmentSummary) {
    setSelectedProfile(establishment);
    if (!user) {
      setSelectedProfileEntries([]);
      return;
    }

    try {
      setSelectedProfileEntries(await api.entries(user.id, establishment.id));
    } catch {
      setSelectedProfileEntries([]); setMessage("No se pudieron cargar las respuestas del establecimiento.");
    }
  }

  function sendReminder(establishmentId: string) {
    const establishment = establishments.find((item) => item.id === establishmentId);
    if (!establishment) {
      setMessage("No se encontro el establecimiento para abrir WhatsApp.");
      return;
    }
    const message = buildAssistedMessage(
      "load_reminder",
      establishment.accommodation_name ?? establishment.establishment_name,
      "",
      weekStart,
    );
    const url = buildWhatsAppDeepLink(establishment.phone ?? establishment.whatsapp, message);
    if (!url) {
      setMessage("Ese establecimiento no tiene telefono para WhatsApp.");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
    setMessage("Se abrio WhatsApp con el mensaje preparado. El envio final se confirma en WhatsApp Web/app.");
  }

  function sendMissingReminders() {
    const pending = compliance.filter((item) => !item.completed);
    let opened = 0;
    pending.forEach((item) => {
      const establishment = establishments.find((candidate) => candidate.id === item.establishment_id);
      const establishmentName = establishment?.accommodation_name ?? item.establishment_name;
      const phone = establishment?.phone ?? establishment?.whatsapp ?? item.whatsapp;
      const message = buildAssistedMessage("load_reminder", establishmentName, "", weekStart);
      const url = buildWhatsAppDeepLink(phone, message);
      if (!url) return;
      window.open(url, "_blank", "noopener,noreferrer");
      opened += 1;
    });
    setMessage(
      opened
        ? `Se prepararon ${opened} enlaces de WhatsApp para pendientes. El envio final queda en WhatsApp Web/app.`
        : "No hay pendientes con telefono para abrir WhatsApp.",
    );
  }

  function openComplianceProfile(item: Compliance) {
    const establishment = establishments.find((candidate) => candidate.id === item.establishment_id) ?? {
      id: item.establishment_id,
      establishment_name: item.establishment_name,
      accommodation_name: item.establishment_name,
      whatsapp: item.whatsapp ?? "",
    };
    void openEstablishmentProfile(establishment);
  }

  if (!user) {
    return (
      <main className="shell">
        <section className="login">
          <div className="login-hero-panel">
            <div className="brand-lockup">
              <LogoMark className="brand-logo hero-logo" src="/el-bolson-logo-transparent.png" />
              <p className="eyebrow">Turismo</p>
            </div>
            <h1>Control de carga y ocupacion semanal</h1>
            <p className="lede">
              Ingreso simple para establecimientos y tablero de seguimiento para usuarios de Turismo.
            </p>
            <div className="login-highlight-grid">
              <span>Ocupacion</span>
              <span>Cumplimiento</span>
              <span>Estadisticas</span>
            </div>
          </div>
          <div className="login-actions" aria-label="Acceso al sistema">
            {loginError ? (
              <div className="login-error" role="alert">
                <AlertTriangle size={18} />
                <span>{loginError}</span>
              </div>
            ) : null}
            {agencyLogin ? <form className="login-card meb-login-card" onSubmit={(event) => { event.preventDefault(); loginAdmin(); }}>
              <div className="panel-title card-title">
                <div>
                  <Users size={21} />
                  <h2>Usuarios de Turismo</h2>
                </div>
                <LogoMark className="brand-logo card-logo" />
              </div>
              <label>
                Usuario
                <input value={adminUsername} onChange={(event) => { setAdminUsername(event.target.value); setLoginError(""); }} />
              </label>
              <label>
                Contrasena
                <input
                  type="password"
                  value={adminPassword}
                  onChange={(event) => { setAdminPassword(event.target.value); setLoginError(""); }}
                />
              </label>
              <button className="primary-button" type="submit">
                <LogIn size={18} />
                <span>Ingresar</span>
              </button>
            </form> : <form className="login-card establishment-login-card" onSubmit={(event) => { event.preventDefault(); login(loginId); }}>
              <div className="panel-title card-title">
                <div>
                  <Building2 size={21} />
                  <h2>Emprendimiento</h2>
                </div>
                <LogoMark className="brand-logo card-logo" />
              </div>
              <label>Tipo de acceso
                <select value={loginMethod} onChange={event => { setLoginMethod(event.target.value as "hc" | "id"); setLoginId(""); setLoginError(""); }}>
                  <option value="hc">HC — Habilitación comercial</option>
                  <option value="id">ID — Identificador anterior</option>
                </select>
              </label>
              <small>Podés ingresar con tu HC o con tu ID anterior. Si compartís HC con otra modalidad, usá tu ID.</small>
              <label>
                {loginMethod === "hc" ? "Número de habilitación comercial (HC)" : "ID del prestador"}
                <input
                  aria-label={loginMethod === "hc" ? "Número de habilitación comercial (HC)" : "ID del prestador"}
                  maxLength={100}
                  placeholder={loginMethod === "hc" ? "Tu HC" : "Tu ID anterior"}
                  value={loginId}
                  onChange={(event) => { setLoginId(event.target.value); setLoginError(""); }}
                />
              </label>
              <button className="secondary-button" type="submit">
                <LogIn size={18} />
                <span>Ingresar</span>
              </button>
            </form>}
            <button type="button" className="secondary-button" onClick={() => { setAgencyLogin(!agencyLogin); setLoginError(""); setAdminPassword(""); }}>
              {agencyLogin ? "Volver al acceso de emprendedores" : "Empleado de la Agencia de Turismo"}
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="topbar-brand">
          <LogoMark className="brand-logo topbar-logo" src="/el-bolson-logo-title.png" />
          <div>
            <p className="eyebrow">Turismo</p>
            <h1>{panelTitle(user)}</h1>
          </div>
        </div>
        <button className="icon-button" onClick={async () => { try { await api.logout(); } finally { setUser(null); } }} title="Salir">
          <LogOut size={19} />
        </button>
      </header>

      {message && !message.startsWith("Backend no disponible") ? (
        <p className="notice">{message}</p>
      ) : null}

      {isAdmin ? (
        <AdminPanel
          accessRole="admin"
          userId={user.id}
          compliance={compliance}
          correctionRequests={correctionRequests}
          stats={stats}
          statsAvailability={statsAvailability}
          period={period}
          compliancePeriod={compliancePeriod}
          weekStart={weekStart}
          statsYear={statsYear}
          statsMonth={statsMonth}
          statsWeekStart={statsWeekStart}
          statsRangeStart={statsRangeStart}
          statsRangeEnd={statsRangeEnd}
          onPeriodChange={setPeriod}
          onCompliancePeriodChange={setCompliancePeriod}
          onWeekChange={setWeekStart}
          onStatsYearChange={setStatsYear}
          onStatsMonthChange={setStatsMonth}
          onStatsWeekStartChange={setStatsWeekStart}
          onStatsRangeStartChange={setStatsRangeStart}
          onStatsRangeEndChange={setStatsRangeEnd}
          onRefreshStats={() => loadStatsData()}
          onRefreshCompliance={() => loadComplianceData()}
          onRefreshCorrections={() => loadCorrectionRequests()}
          establishments={establishments}
          lastCreatedId={lastCreatedId}
          selectedProfile={selectedProfile}
          selectedProfileEntries={selectedProfileEntries}
          onCreateEstablishment={createEstablishment}
          onUpdateEstablishment={updateEstablishment}
          onDeleteEstablishment={deleteEstablishment}
          onOpenEstablishment={openEstablishmentProfile}
          onOpenCompliance={openComplianceProfile}
          onSendReminder={sendReminder}
          onSendMissingReminders={sendMissingReminders}
          onReviewCorrectionRequest={reviewCorrectionRequest}
          onCloseProfile={() => {
            setSelectedProfile(null);
            setSelectedProfileEntries([]);
          }}
        />
      ) : canViewStats ? (
        <AdminPanel
          accessRole="marketing"
          userId={user.id}
          compliance={[]}
          correctionRequests={[]}
          stats={stats}
          statsAvailability={statsAvailability}
          period={period}
          compliancePeriod={compliancePeriod}
          weekStart={weekStart}
          statsYear={statsYear}
          statsMonth={statsMonth}
          statsWeekStart={statsWeekStart}
          statsRangeStart={statsRangeStart}
          statsRangeEnd={statsRangeEnd}
          onPeriodChange={setPeriod}
          onCompliancePeriodChange={setCompliancePeriod}
          onWeekChange={setWeekStart}
          onStatsYearChange={setStatsYear}
          onStatsMonthChange={setStatsMonth}
          onStatsWeekStartChange={setStatsWeekStart}
          onStatsRangeStartChange={setStatsRangeStart}
          onStatsRangeEndChange={setStatsRangeEnd}
          onRefreshStats={() => loadStatsData()}
          onRefreshCompliance={() => undefined}
          onRefreshCorrections={() => undefined}
          establishments={[]}
          lastCreatedId={lastCreatedId}
          selectedProfile={null}
          selectedProfileEntries={[]}
          onCreateEstablishment={() => undefined}
          onUpdateEstablishment={() => undefined}
          onDeleteEstablishment={() => undefined}
          onOpenEstablishment={() => undefined}
          onOpenCompliance={() => undefined}
          onSendReminder={() => undefined}
          onSendMissingReminders={() => undefined}
          onReviewCorrectionRequest={() => undefined}
          onCloseProfile={() => undefined}
        />
      ) : isTourism ? (
        <TourismPanel
          establishments={establishments}
          onRefresh={() => loadTourismData()}
        />
      ) : (
        <EstablishmentPanel
          establishment={user}
          entries={ownEntries}
          weekStart={weekStart}
          occupancySegment={occupancySegment}
          occupiedPlaces={occupiedPlaces}
          occupiedUnits={occupiedUnits}
          notes={notes}
          onWeekChange={setWeekStart}
          onOccupancySegmentChange={setOccupancySegment}
          onPlacesChange={setOccupiedPlaces}
          onUnitsChange={setOccupiedUnits}
          onNotesChange={setNotes}
          onSave={saveEntry}
          onSelectEmptyDate={(date) => {
            setWeekStart(date);
            setOccupancySegment(occupancySegmentFor(user));
            setOccupiedPlaces(0);
            setOccupiedUnits(0);
            setNotes("");
            setMessage("Dia seleccionado para cargar.");
          }}
          onEdit={(entry) => {
            setWeekStart(entry.week_start);
            setOccupancySegment(entry.occupancy_segment ?? "general");
            setOccupiedPlaces(entry.occupied_places);
            setOccupiedUnits(entry.occupied_units);
            setNotes(entry.notes ?? "");
            setMessage("Carga lista para editar.");
          }}
          onDelete={deleteEntry}
          onCreateCorrectionRequest={createCorrectionRequest}
        />
      )}
    </main>
  );
}

function EstablishmentPanel(props: {
  establishment: User;
  entries: Entry[];
  weekStart: string;
  occupancySegment: OccupancySegment;
  occupiedPlaces: number | "";
  occupiedUnits: number | "";
  notes: string;
  onWeekChange: (value: string) => void;
  onOccupancySegmentChange: (value: OccupancySegment) => void;
  onPlacesChange: (value: number | "") => void;
  onUnitsChange: (value: number | "") => void;
  onNotesChange: (value: string) => void;
  onSave: (edited?: Entry) => Promise<boolean>;
  onSelectEmptyDate: (date: string) => void;
  onEdit: (entry: Entry) => void;
  onDelete: (weekStart: string, occupancySegment: OccupancySegment) => void;
  onCreateCorrectionRequest: (payload: CorrectionRequestPayload) => void;
}) {
  const correctionFields = [
    { value: "temporary_leave_end", label: "Fin de baja temporal", current: props.establishment.temporary_leave_end },
    { value: "temporary_leave_start", label: "Inicio de baja temporal", current: props.establishment.temporary_leave_start },
    { value: "commercial_closure_date", label: "Fecha de baja comercial", current: props.establishment.commercial_closure_date },
    { value: "registration_date", label: "Fecha de alta", current: props.establishment.registration_date },
    { value: "accommodation_name", label: "Nombre de alojamiento", current: props.establishment.accommodation_name ?? props.establishment.establishment_name },
    { value: "social_reason", label: "Razon social", current: props.establishment.social_reason },
    { value: "address", label: "Direccion", current: props.establishment.address },
    { value: "phone", label: "Telefono", current: props.establishment.phone ?? props.establishment.whatsapp },
    { value: "email", label: "Correo", current: props.establishment.email },
    { value: "habilitation_number", label: "Nro. de habilitacion", current: props.establishment.habilitation_number },
    { value: "nomenclature", label: "Nomenclatura", current: props.establishment.nomenclature },
    { value: "neighborhood", label: "Barrio", current: props.establishment.neighborhood },
    { value: "units", label: "Unidades habilitadas", current: formatOptionalNumber(props.establishment.units) },
    { value: "places", label: "Plazas habilitadas", current: formatOptionalNumber(props.establishment.places) },
    { value: "accommodation_type", label: "Tipo de alojamiento", current: props.establishment.accommodation_type },
  ];
  const correctionDialog = useRef<HTMLDialogElement>(null);
  const [profileExpanded, setProfileExpanded] = useState(false);
  const loadForm = useRef<HTMLFormElement>(null);

  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);

  function editEntry(entry: Entry) {
    setEditingEntry({ ...entry });
  }
  const [correctionField, setCorrectionField] = useState(correctionFields[0].value);
  const [correctionValue, setCorrectionValue] = useState("");
  const [correctionNotes, setCorrectionNotes] = useState("");
  const hasCurrentWeek = props.entries.some((entry) => entry.week_start === props.weekStart);
  const loadStatus = hasCurrentWeek ? "Carga completa para el dia seleccionado" : "Falta cargar este dia";
  const entriesByDate = useMemo(
    () => props.entries.reduce((map, entry) => {
      const dayEntries = map.get(entry.week_start) ?? [];
      map.set(entry.week_start, [...dayEntries, entry]);
      return map;
    }, new Map<string, Entry[]>()),
    [props.entries],
  );
  const segmentOptions: OccupancySegment[] = hasCampingDormisOptions(props.establishment)
    ? ["camping", "dormis"]
    : ["general"];
  const calendarDays = useMemo(() => calendarDaysFor(props.weekStart), [props.weekStart]);
  const availablePlaces = typeof props.establishment.places === "number"
    ? Math.max(props.establishment.places - Number(props.occupiedPlaces), 0)
    : undefined;
  const availableUnits = typeof props.establishment.units === "number"
    ? Math.max(props.establishment.units - Number(props.occupiedUnits), 0)
    : undefined;
  const selectedCorrectionField = correctionFields.find((field) => field.value === correctionField) ?? correctionFields[0];

  function submitCorrectionRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onCreateCorrectionRequest({
      field_name: correctionField,
      requested_value: correctionValue.trim(),
      notes: correctionNotes.trim(),
    });
    setCorrectionValue("");
    setCorrectionNotes("");
  }

  function selectOccupancySegment(segment: OccupancySegment) {
    props.onOccupancySegmentChange(segment);
    const matchingEntry = props.entries.find(
      (entry) => entry.week_start === props.weekStart && (entry.occupancy_segment ?? "general") === segment,
    );
    if (!matchingEntry) {
      props.onPlacesChange("");
      props.onUnitsChange("");
      props.onNotesChange("");
      return;
    }
    props.onPlacesChange(matchingEntry.occupied_places);
    props.onUnitsChange(matchingEntry.occupied_units);
    props.onNotesChange(matchingEntry.notes ?? "");
  }

  function selectWeekStart(value: string) {
    props.onWeekChange(value);
    const matchingEntry = props.entries.find(
      (entry) => entry.week_start === value && (entry.occupancy_segment ?? "general") === props.occupancySegment,
    );
    if (!matchingEntry) {
      props.onPlacesChange("");
      props.onUnitsChange("");
      props.onNotesChange("");
      return;
    }
    props.onPlacesChange(matchingEntry.occupied_places);
    props.onUnitsChange(matchingEntry.occupied_units);
    props.onNotesChange(matchingEntry.notes ?? "");
  }

  return (
    <>
      {editingEntry && <EntryEditDialog entry={editingEntry} onSave={props.onSave} onClose={() => setEditingEntry(null)} />}
      <section className="status-strip">
        <div className={hasCurrentWeek ? "status ok" : "status warn"}>
          {hasCurrentWeek ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
          <span>{loadStatus}</span>
        </div>
      </section>

      <section className="panel merchant-profile-panel">
        <div className="panel-header">
          <div className="panel-title">
            <Building2 size={21} />
            <h2>Mis datos del establecimiento</h2>
          </div>
          <button type="button" className="secondary-button" aria-expanded={profileExpanded} aria-controls="merchant-profile-details" onClick={() => setProfileExpanded((expanded) => !expanded)}>
            {profileExpanded ? "Minimizar datos" : "Ver mis datos"}
          </button>
        </div>
        <div id="merchant-profile-details" hidden={!profileExpanded}>
        <span className="count-badge">ID: {props.establishment.id} · HC: {props.establishment.habilitation_number || "Sin informar"}</span>
        <div className="profile-grid merchant-data-grid">
          <ProfileField label="Historial de bajas temporales" value={props.establishment.temporary_leave_history?.map(p => `${p.start} al ${p.end}`).join("; ") || "Sin bajas históricas registradas"} />
          <ProfileField label="Fin de baja temporal" value={props.establishment.temporary_leave_end} />
          <ProfileField label="Inicio de baja temporal" value={props.establishment.temporary_leave_start} />
          <ProfileField label="Fecha de baja comercial" value={props.establishment.commercial_closure_date} />
          <ProfileField label="Fecha de alta" value={props.establishment.registration_date || "Activo desde siempre"} />
          <ProfileField label="Nombre de alojamiento" value={props.establishment.accommodation_name ?? props.establishment.establishment_name} />
          <ProfileField label="Razon social" value={props.establishment.social_reason} />
          <ProfileField label="Direccion" value={props.establishment.address} />
          <ProfileField label="Telefono" value={props.establishment.phone ?? props.establishment.whatsapp} />
          <ProfileField label="Correo" value={props.establishment.email} />
          <ProfileField label="Tipo de alojamiento" value={props.establishment.accommodation_type} />
          <ProfileField label="Nro. de categoria" value={props.establishment.category_numbers?.join(", ") ?? props.establishment.category_number?.toString()} />
          <ProfileField label="Nro. de habilitacion" value={props.establishment.habilitation_number} />
          <ProfileField label="Nomenclatura" value={props.establishment.nomenclature} />
          <ProfileField label="Barrio" value={props.establishment.neighborhood} />
          <ProfileField label="Unidades habilitadas" value={formatOptionalNumber(props.establishment.units)} />
          <ProfileField label="Plazas habilitadas" value={formatOptionalNumber(props.establishment.places)} />
        </div>
        <button className="secondary-button inline-button" type="button" onClick={() => correctionDialog.current?.showModal()}>Notificar error</button>
        <dialog ref={correctionDialog} className="panel correction-dialog" aria-labelledby="correction-title">
        <button type="button" className="secondary-button" onClick={() => correctionDialog.current?.close()} aria-label="Cerrar notificación">Cerrar</button>
        <form className="correction-request-form" onSubmit={submitCorrectionRequest}>
          <div>
            <strong id="correction-title">Notificar error en mis datos</strong>
            <small>La solicitud queda pendiente hasta que un usuario admin la autorice.</small>
          </div>
          <label>
            Dato a corregir
            <select value={correctionField} onChange={(event) => { setCorrectionField(event.target.value); setCorrectionValue(""); }}>
              {correctionFields.map((field) => <option key={field.value} value={field.value}>{field.label}</option>)}
            </select>
          </label>
          <label>
            Valor actual
            <input value={selectedCorrectionField.current ?? "Sin dato cargado"} disabled />
          </label>
          <label>
            Dato correcto
            <input type={["registration_date", "commercial_closure_date", "temporary_leave_start", "temporary_leave_end"].includes(correctionField) ? "date" : "text"} value={correctionValue} onChange={(event) => setCorrectionValue(event.target.value)} required />
          </label>
          <label>
            Comentario
            <textarea value={correctionNotes} onChange={(event) => setCorrectionNotes(event.target.value)} placeholder="Ej.: cambio de telefono, direccion mal escrita, unidades actualizadas" />
          </label>
          <button className="secondary-button inline-button" type="submit">
            <AlertTriangle size={17} />
            <span>Enviar alerta</span>
          </button>
        </form>
        </dialog>
        </div>
      </section>

      <section className="workspace-grid">
        <form ref={loadForm} className="panel merchant-load-panel" onSubmit={(event) => { event.preventDefault(); props.onSave(); }}>
          <div className="panel-title">
            <CalendarDays size={21} />
            <h2>{props.entries.some((entry) => entry.week_start === props.weekStart && (entry.occupancy_segment ?? "general") === props.occupancySegment) ? "Editar carga del día" : "Carga diaria"}</h2>
          </div>
          <label>
            Dia
            <input type="date" value={props.weekStart} onChange={(event) => selectWeekStart(event.target.value)} />
          </label>
          <div className="calendar-card">
            <div className="calendar-header">
              <strong>{parseDateInput(props.weekStart).toLocaleDateString("es-AR", { month: "long", year: "numeric" })}</strong>
              <span>Verde cargado · amarillo pendiente</span>
            </div>
            <div className="calendar-grid calendar-weekdays">
              {["L", "M", "M", "J", "V", "S", "D"].map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}
            </div>
            <div className="calendar-grid">
              {calendarDays.map((date, index) => {
                if (!date) {
                  return <span className="calendar-empty" key={`empty-${index}`} />;
                }
                const dayEntries = entriesByDate.get(date) ?? [];
                const entry = dayEntries.find((candidate) => (candidate.occupancy_segment ?? "general") === props.occupancySegment);
                const dayPlaces = dayEntries.reduce((sum, candidate) => sum + candidate.occupied_places, 0);
                const dayUnits = dayEntries.reduce((sum, candidate) => sum + candidate.occupied_units, 0);
                const isSelected = date === props.weekStart;
                return (
                  <button
                    className={[
                      "calendar-day",
                      entry ? "loaded" : "missing",
                      isSelected ? "selected" : "",
                    ].filter(Boolean).join(" ")}
                    key={date}
                    type="button"
                    title={entry ? "Editar carga" : "Cargar este dia"}
                    onClick={() => entry ? editEntry(entry) : props.onSelectEmptyDate(date)}
                  >
                    <span>{parseDateInput(date).getDate()}</span>
                    {dayEntries.length ? <small>{dayPlaces}p / {dayUnits}u</small> : <small>Pendiente</small>}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="field-grid">
            {segmentOptions.length > 1 ? (
              <label>
                Tipo de carga
                <select value={props.occupancySegment} onChange={(event) => selectOccupancySegment(event.target.value as OccupancySegment)}>
                  {segmentOptions.map((segment) => (
                    <option key={segment} value={segment}>{occupancySegmentLabels[segment]}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              Plazas ocupadas
              <input
                type="number"
                min="0"
                required step="1" inputMode="numeric" onFocus={(event) => { if (event.currentTarget.value === "0") event.currentTarget.select(); }} onBlur={(event) => { if (event.currentTarget.value !== "") event.currentTarget.value = String(Number(event.currentTarget.value)); }} value={props.occupiedPlaces}
                onChange={(event) => props.onPlacesChange(event.target.value === "" ? "" : Number(event.target.value))}
              />
            </label>
            <label>
              Unidades ocupadas
              <input
                type="number"
                min="0"
                required step="1" inputMode="numeric" onFocus={(event) => { if (event.currentTarget.value === "0") event.currentTarget.select(); }} onBlur={(event) => { if (event.currentTarget.value !== "") event.currentTarget.value = String(Number(event.currentTarget.value)); }} value={props.occupiedUnits}
                onChange={(event) => props.onUnitsChange(event.target.value === "" ? "" : Number(event.target.value))}
              />
            </label>
          </div>
          <label>
            Observaciones
            <textarea value={props.notes} onChange={(event) => props.onNotesChange(event.target.value)} />
          </label>
          <button className="primary-button" type="submit">
            <Save size={18} />
            <span>Guardar carga</span>
          </button>
        </form>

        <section className="panel merchant-history-panel">
          <div className="panel-title">
            <ClipboardList size={21} />
            <h2>Cargas previas</h2>
          </div>
          <div className="availability-card">
            <div className="availability-heading">
              <strong>Disponibilidad del dia seleccionado</strong>
              <span>{props.weekStart}</span>
            </div>
            <div className="availability-grid">
              <div>
                <span>Plazas disponibles</span>
                <strong>{formatOptionalNumber(availablePlaces)}</strong>
                <small>{formatOptionalNumber(props.establishment.places)} capacidad</small>
              </div>
              <div>
                <span>Unidades disponibles</span>
                <strong>{formatOptionalNumber(availableUnits)}</strong>
                <small>{formatOptionalNumber(props.establishment.units)} capacidad</small>
              </div>
            </div>
          </div>
          <div className="table">
            <div className="table-row table-head">
              <span>Dia</span>
              <span>Tipo</span>
              <span>Plazas</span>
              <span>Unidades</span>
              <span></span>
            </div>
            {props.entries.map((entry) => (
              <div className="table-row" key={entry.id}>
                <span>{entry.week_start}</span>
                <span>{occupancySegmentLabels[(entry.occupancy_segment ?? "general") as OccupancySegment]}</span>
                <strong>{entry.occupied_places}</strong>
                <strong>{entry.occupied_units}</strong>
                <span className="row-actions">
                  <button className="icon-button compact-icon" type="button" title="Editar carga" onClick={() => editEntry(entry)}>
                    <Pencil size={16} />
                  </button>
                  <button className="icon-button compact-icon danger-icon" type="button" title="Eliminar carga" onClick={() => props.onDelete(entry.week_start, (entry.occupancy_segment ?? "general") as OccupancySegment)}>
                    <Trash2 size={16} />
                  </button>
                </span>
                <EntryObservation notes={entry.notes} />
              </div>
            ))}
          </div>
        </section>
      </section>
    </>
  );
}

function EntryEditDialog({ entry, onSave, onClose }: {
  entry: Entry;
  onSave: (edited?: Entry) => Promise<boolean>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Omit<Entry, "occupied_places" | "occupied_units"> & { occupied_places: number | ""; occupied_units: number | "" }>({ ...entry });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (draft.occupied_places === "" || draft.occupied_units === "") { setError("Completá plazas y unidades; 0 es válido."); return; }
    setSaving(true);
    setError("");
    try {
      if (await onSave({ ...draft, occupied_places: Number(draft.occupied_places), occupied_units: Number(draft.occupied_units) })) onClose();
      else setError("No se pudo guardar. Tus cambios siguen aquí para reintentar.");
    } catch {
      setError("No se pudo guardar. Tus cambios siguen aquí para reintentar.");
    } finally { setSaving(false); }
  }
  return (
    <dialog ref={dialog} className="panel entry-edit-dialog" aria-labelledby="entry-edit-title" onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
      <form onSubmit={submit}>
        <h2 id="entry-edit-title">Editar carga del día</h2>
        <p>{entry.week_start} · {occupancySegmentLabels[(entry.occupancy_segment ?? "general") as OccupancySegment]}</p>
        <fieldset disabled={saving}>
          <div className="field-grid">
            <label>Plazas ocupadas<input autoFocus type="number" min="0" step="1" required inputMode="numeric" onFocus={(event) => { if (event.currentTarget.value === "0") event.currentTarget.select(); }} onBlur={(event) => { if (event.currentTarget.value !== "") event.currentTarget.value = String(Number(event.currentTarget.value)); }} value={draft.occupied_places} onChange={(event) => setDraft({ ...draft, occupied_places: event.target.value === "" ? "" : Number(event.target.value) })} /></label>
            <label>Unidades ocupadas<input type="number" min="0" step="1" required inputMode="numeric" onFocus={(event) => { if (event.currentTarget.value === "0") event.currentTarget.select(); }} onBlur={(event) => { if (event.currentTarget.value !== "") event.currentTarget.value = String(Number(event.currentTarget.value)); }} value={draft.occupied_units} onChange={(event) => setDraft({ ...draft, occupied_units: event.target.value === "" ? "" : Number(event.target.value) })} /></label>
          </div>
          <label>Observaciones<textarea value={draft.notes ?? ""} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="entry-edit-actions">
          <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary-button" disabled={saving}>{saving ? "Guardando…" : "Guardar cambios"}</button>
        </div>
      </form>
    </dialog>
  );
}

function EntryObservation({ notes }: { notes?: string }) {
  if (!notes?.trim()) return null;
  return (
    <div className="entry-observation">
      <strong>Observaciones: </strong>{notes}
    </div>
  );
}

function TourismPanel(props: {
  establishments: EstablishmentSummary[];
  onRefresh: () => void;
}) {
  const [search, setSearch] = useState("");
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [meetingState, setMeetingState] = useState<"loading" | "ready" | "error">("loading");
  const [sortBy, setSortBy] = useState("participation");
  const [meetingsLoaded, setMeetingsLoaded] = useState(false);
  async function refreshMeetings() {
    setMeetingState("loading");
    try { setMeetings(await api.meetings()); setMeetingsLoaded(true); setMeetingState("ready"); }
    catch { setMeetingState("error"); }
  }
  useEffect(() => { void refreshMeetings(); }, []);
  const filteredEstablishments = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return props.establishments;
    return props.establishments.filter((item) =>
      [
        item.id,
        item.habilitation_number,
        item.accommodation_name,
        item.establishment_name,
        item.address,
        item.phone,
        item.accommodation_type,
        item.social_reason,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    );
  }, [props.establishments, search]);
  const totalResponses = props.establishments.reduce((sum, item) => sum + (item.response_count ?? 0), 0);
  const activeRespondents = props.establishments.filter((item) => (item.response_count ?? 0) > 0).length;


  return (
    <section className="tourism-dashboard">
      <div className="dashboard-hero tourism-hero">
        <div>
          <p className="eyebrow">Equipo Turismo</p>
          <h2>Participación en cargas y reuniones</h2>
          <p>Compará la participación en cargas de ocupación y la asistencia a reuniones. Cada barra muestra su cantidad, total y porcentaje.</p>
        </div>
        <div className="dashboard-hero-mark">
          <LogoMark className="dashboard-logo" src="/el-bolson-logo-transparent.png" />
        </div>
      </div>

      <div className="dashboard-metrics">
        <div className="dashboard-metric-card">
          <span>Alojamientos</span>
          <strong>{props.establishments.length}</strong>
          <small>en el listado oficial</small>
        </div>
        <div className="dashboard-metric-card green-card">
          <span>Con respuestas</span>
          <strong>{activeRespondents}</strong>
          <small>{totalResponses} cargas totales</small>
        </div>
        <div className="dashboard-metric-card amber-card">
          <span>Sin respuestas</span>
          <strong>{props.establishments.length - activeRespondents}</strong>
          <small>para seguimiento</small>
        </div>
      </div>

      {meetingsLoaded && <MeetingEditor meetings={meetings} establishments={props.establishments} onSaved={saved => setMeetings(current => [...current.filter(meeting => meeting.id !== saved.id), saved])} />}
      <section className="panel tourism-ranking-panel">
        <div className="panel-header">
          <div className="panel-title">
            <ClipboardList size={21} />
            <h2>Alojamientos por participacion</h2>
            <p>Cargas: participación acumulada desde el 01/11/2026, descontando bajas. Reuniones: asistencias sobre todas las reuniones registradas, sin descontar bajas.</p>
          </div>
          <button className="secondary-button inline-button" type="button" onClick={() => { props.onRefresh(); void refreshMeetings(); }}>
            Actualizar
          </button>
        </div>
        <div className="search-box">
          <Search size={18} />
          <input
            aria-label="Buscar alojamiento"
            placeholder="Buscar alojamiento, ID, HC, direccion o categoria"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <label>Ordenar alojamientos
          <select value={sortBy} onChange={event => setSortBy(event.target.value)}>
            <option value="participation">Mayor participación en cargas</option>
            <option value="attendance" disabled={meetingState !== "ready"}>Mayor asistencia a reuniones</option>
          </select>
        </label>
        {meetingState === "error" && <p role="alert">No se pudieron cargar las reuniones. Usá Actualizar para reintentar; no se muestran como cero.</p>}
        <div className="tourism-ranking-list">
          {[...filteredEstablishments].sort((a, b) => (sortBy === "attendance" && meetingState === "ready" ? meetingAttendance(meetings, b.id).count - meetingAttendance(meetings, a.id).count : (b.participation_percent ?? -1) - (a.participation_percent ?? -1)) || a.establishment_name.localeCompare(b.establishment_name)).map((item, index) => {
            const responseCount = item.responded_days ?? 0;
            const width = item.participation_percent ?? 0;
            const attendance = meetingAttendance(meetings, item.id);
            return (
              <article className="tourism-ranking-item" key={item.id}>
                <div className="ranking-position">{index + 1}</div>
                <div className="ranking-main">
                  <div className="ranking-title-row">
                    <strong>{item.accommodation_name ?? item.establishment_name}</strong>
                    <span>{item.participation_percent == null ? "Sin días evaluables" : item.participation_percent.toFixed(1) + "%"} · {responseCount}/{item.active_days ?? "—"} días</span>
                  </div>
                  <small>Cargas: {responseCount} días respondidos de {item.active_days ?? "—"} días activos; se descuentan las bajas.</small>
                  <div className="ranking-progress">
                    <span style={{ width: `${width}%` }} />
                  </div>
                  <p className="meeting-bar-label">Reuniones: {meetingState !== "ready" ? (meetingState === "loading" ? "Cargando…" : "Datos no disponibles") : attendance.total ? `${attendance.count} de ${attendance.total} reuniones (${attendance.percent.toFixed(2)}%)` : "Sin reuniones registradas"}</p>
                  {meetingState === "ready" && <div className="ranking-progress meeting-progress" role="progressbar" aria-label="Asistencia a reuniones" aria-valuemin={0} aria-valuemax={100} aria-valuenow={attendance.percent}><span style={{ width: `${attendance.percent}%` }} /></div>}
                  <div className="ranking-meta">
                    <small>ID: {item.id} · HC: {item.habilitation_number || "Sin informar"}</small>
                    <small>{item.accommodation_type ?? "Sin categoria"}</small>
                    <small>{item.last_response ? `Ultima carga ${item.last_response}` : "Sin cargas"}</small>
                    <small>{formatOptionalNumber(item.places)} plazas / {formatOptionalNumber(item.units)} unidades</small>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </section>
  );
}

function AdminPanel(props: {
  accessRole: "admin" | "marketing";
  userId: string;
  compliance: Compliance[];
  correctionRequests: CorrectionRequest[];
  stats: StatsResponse;
  statsAvailability: StatsAvailability;
  period: string;
  compliancePeriod: string;
  weekStart: string;
  statsYear: number;
  statsMonth: number;
  statsWeekStart: string;
  statsRangeStart: string;
  statsRangeEnd: string;
  onPeriodChange: (value: string) => void;
  onCompliancePeriodChange: (value: string) => void;
  onWeekChange: (value: string) => void;
  onStatsYearChange: (value: number) => void;
  onStatsMonthChange: (value: number) => void;
  onStatsWeekStartChange: (value: string) => void;
  onStatsRangeStartChange: (value: string) => void;
  onStatsRangeEndChange: (value: string) => void;
  onRefreshStats: () => void;
  onRefreshCompliance: () => void;
  onRefreshCorrections: () => void;
  establishments: EstablishmentSummary[];
  lastCreatedId: string;
  selectedProfile: EstablishmentSummary | null;
  selectedProfileEntries: Entry[];
  onCreateEstablishment: (payload: EstablishmentPayload) => void;
  onUpdateEstablishment: (establishmentId: string, payload: EstablishmentPayload) => void;
  onDeleteEstablishment: (establishmentId: string) => void;
  onOpenEstablishment: (establishment: EstablishmentSummary) => void;
  onOpenCompliance: (item: Compliance) => void;
  onSendReminder: (establishmentId: string) => void;
  onSendMissingReminders: () => void;
  onReviewCorrectionRequest: (requestId: string, status: "approved" | "rejected") => void;
  onCloseProfile: () => void;
}) {
  const canManage = props.accessRole === "admin";
  const [newHabilitation, setNewHabilitation] = useState("");
  const [newParcelNumber, setNewParcelNumber] = useState("");
  const [newAccommodationName, setNewAccommodationName] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newUnits, setNewUnits] = useState("");
  const [newPlaces, setNewPlaces] = useState("");
  const [newAccommodationType, setNewAccommodationType] = useState(accommodationTypes[0]);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editHabilitation, setEditHabilitation] = useState("");
  const [editParcelNumber, setEditParcelNumber] = useState("");
  const [editAccommodationName, setEditAccommodationName] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editUnits, setEditUnits] = useState("");
  const [editPlaces, setEditPlaces] = useState("");
  const [editAccommodationType, setEditAccommodationType] = useState(accommodationTypes[0]);
  const [editRegistrationDate, setEditRegistrationDate] = useState("");
  const [editCommercialClosureDate, setEditCommercialClosureDate] = useState("");
  const [editTemporaryLeaveStart, setEditTemporaryLeaveStart] = useState("");
  const [editTemporaryLeaveEnd, setEditTemporaryLeaveEnd] = useState("");
  const [editLeaveHistory, setEditLeaveHistory] = useState<{ start: string; end: string }[]>([]);
  const [historyStart, setHistoryStart] = useState("");
  const [historyEnd, setHistoryEnd] = useState("");
  const [establishmentSearch, setEstablishmentSearch] = useState("");
  const [complianceSearch, setComplianceSearch] = useState("");
  const [complianceStatusFilter, setComplianceStatusFilter] = useState("all");
  const [communicationOpen, setCommunicationOpen] = useState(false);
  const [communicationMode, setCommunicationMode] = useState<"single" | "bulk" | "group">("single");
  const [communicationTargetId, setCommunicationTargetId] = useState("");
  const [bulkTargetIds, setBulkTargetIds] = useState<string[]>([]);
  const [bulkTargetIndex, setBulkTargetIndex] = useState(0);
  const [bulkSentIds, setBulkSentIds] = useState<string[]>([]);
  const [groupCopyStatus, setGroupCopyStatus] = useState("");
  const [apiSendStatus, setApiSendStatus] = useState("");
  const [apiSending, setApiSending] = useState(false);
  const [communicationTemplate, setCommunicationTemplate] = useState(communicationTemplates[0].value);
  const [communicationDetail, setCommunicationDetail] = useState("");
  const [adminView, setAdminView] = useState<"dashboard" | "create" | "compliance" | "corrections">("dashboard");

  const filteredEstablishments = useMemo(() => {
    const query = establishmentSearch.trim().toLowerCase();
    if (!query) return props.establishments;
    return props.establishments.filter((item) =>
      [
        item.id,
        item.habilitation_number,
        item.parcel_number,
        item.accommodation_name,
        item.establishment_name,
        item.address,
        item.phone,
        item.whatsapp,
        item.social_reason,
        item.email,
        item.habilitation_number,
        item.nomenclature,
        item.neighborhood,
        item.accommodation_type,
        item.temporary_leave_start,
        item.temporary_leave_end,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    );
  }, [establishmentSearch, props.establishments]);

  const filteredCompliance = useMemo(() => {
    const query = complianceSearch.trim().toLowerCase();
    return props.compliance.filter((item) =>
      (complianceStatusFilter === "all"
        || (complianceStatusFilter === "complete" && item.completed)
        || (complianceStatusFilter === "missing" && !item.completed))
      && (!query || [item.establishment_id, props.establishments.find((est) => est.id === item.establishment_id)?.habilitation_number, item.establishment_name, item.whatsapp]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))),
    );
  }, [complianceSearch, complianceStatusFilter, props.compliance]);

  const missingPhones = props.establishments.filter((item) => !item.phone && !item.whatsapp).length;
  const completedCompliance = props.compliance.filter((item) => item.completed).length;
  const pendingCompliance = Math.max(props.compliance.length - completedCompliance, 0);
  const totalPlaces = props.establishments.reduce((sum, item) => sum + (item.places ?? 0), 0);
  const totalUnits = props.establishments.reduce((sum, item) => sum + (item.units ?? 0), 0);
  const communicationTargets = useMemo(
    () => props.establishments.filter((item) => item.phone || item.whatsapp),
    [props.establishments],
  );
  const bulkCommunicationTargets = useMemo(
    () => filteredCompliance
      .filter((item) => !item.completed && targetHasPhone(item.establishment_id))
      .map((item) => item.establishment_id),
    [filteredCompliance, props.establishments],
  );
  const selectedCommunicationTarget = useMemo(
    () => {
      if (communicationMode === "bulk") {
        const bulkTargetId = bulkTargetIds[bulkTargetIndex];
        return props.establishments.find((item) => item.id === bulkTargetId);
      }
      return communicationTargets.find((item) => item.id === communicationTargetId) ?? communicationTargets[0];
    },
    [bulkTargetIds, bulkTargetIndex, communicationMode, communicationTargetId, communicationTargets, props.establishments],
  );
  const communicationMessage = communicationMode === "group"
    ? buildGroupAssistedMessage(communicationTemplate, communicationDetail, props.weekStart)
    : buildAssistedMessage(
        communicationTemplate,
        selectedCommunicationTarget?.accommodation_name ?? selectedCommunicationTarget?.establishment_name ?? "establecimiento",
        communicationDetail,
        props.weekStart,
      );
  const selectedYearHasData = hasYearData(props.statsAvailability, props.statsYear);
  const selectedMonthHasData = hasMonthData(props.statsAvailability, props.statsYear, props.statsMonth);
  const selectedPeriodHasData = props.period === "yearly"
    ? selectedYearHasData
    : props.period === "monthly"
      ? selectedMonthHasData
      : true;
  const statsResponseCount = props.stats.type_rows.reduce((sum, row) => sum + row.response_count, 0);
  const statsExpectedResponses = props.stats.type_rows.reduce((sum, row) => sum + row.expected_responses, 0);
  const statsPendingResponses = Math.max(statsExpectedResponses - statsResponseCount, 0);
  const statsResponseRate = statsExpectedResponses
    ? Math.round((statsResponseCount / statsExpectedResponses) * 100)
    : 0;
  const shouldShowEmptyStats = !selectedPeriodHasData || statsResponseCount === 0;
  const bulkTotal = bulkTargetIds.length;
  const bulkCurrentNumber = bulkTotal ? bulkTargetIndex + 1 : 0;
  const bulkProgress = bulkTotal ? Math.round((bulkSentIds.length / bulkTotal) * 100) : 0;
  const selectedApiTemplateName = whatsappApiTemplateNames[communicationTemplate];
  const apiEstimatedCost = bulkTotal * whatsappApiEstimatedCostArs;

  useEffect(() => {
    if (!props.selectedProfile && !communicationOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (communicationOpen) {
        setCommunicationOpen(false);
        return;
      }
      if (props.selectedProfile) {
        closeProfileModal();
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [communicationOpen, props.selectedProfile]);

  function submitEstablishment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onCreateEstablishment({
      habilitation_number: newHabilitation.trim(),
      parcel_number: newParcelNumber.trim(),
      accommodation_name: newAccommodationName.trim(),
      address: newAddress.trim(),
      phone: newPhone.trim(),
      units: parseOptionalNumber(newUnits),
      places: parseOptionalNumber(newPlaces),
      accommodation_type: newAccommodationType,
    });
    setNewHabilitation("");
    setNewParcelNumber("");
    setNewAccommodationName("");
    setNewAddress("");
    setNewPhone("");
    setNewUnits("");
    setNewPlaces("");
    setNewAccommodationType(accommodationTypes[0]);
  }

  function startEditingProfile(establishment: EstablishmentSummary) {
    setEditHabilitation(establishment.habilitation_number ?? "");
    setEditParcelNumber(establishment.parcel_number ?? "");
    setEditAccommodationName(establishment.accommodation_name ?? establishment.establishment_name);
    setEditAddress(establishment.address ?? "");
    setEditPhone(establishment.phone ?? establishment.whatsapp ?? "");
    setEditUnits(formatEditNumber(establishment.units));
    setEditPlaces(formatEditNumber(establishment.places));
    setEditAccommodationType(establishment.accommodation_type ?? accommodationTypes[0]);
    setEditRegistrationDate(establishment.registration_date ?? "");
    setEditCommercialClosureDate(establishment.commercial_closure_date ?? "");
    setEditTemporaryLeaveStart(establishment.temporary_leave_start ?? "");
    setEditTemporaryLeaveEnd(establishment.temporary_leave_end ?? "");
    setEditLeaveHistory(establishment.temporary_leave_history ?? []);
    setHistoryStart("");
    setHistoryEnd("");
    setEditingProfile(true);
  }

  function saveProfileEdit(establishment: EstablishmentSummary) {
    props.onUpdateEstablishment(establishment.id, {
      habilitation_number: editHabilitation.trim(),
      parcel_number: editParcelNumber.trim(),
      accommodation_name: editAccommodationName.trim(),
      address: editAddress.trim(),
      phone: editPhone.trim(),
      units: parseOptionalNumber(editUnits),
      places: parseOptionalNumber(editPlaces),
      accommodation_type: editAccommodationType,
      registration_date: editRegistrationDate || undefined,
      commercial_closure_date: editCommercialClosureDate || undefined,
      temporary_leave_start: editTemporaryLeaveStart || undefined,
      temporary_leave_end: editTemporaryLeaveEnd || undefined,
      temporary_leave_history: editLeaveHistory,
    });
    setEditingProfile(false);
  }

  async function copyLastId() {
    if (!props.lastCreatedId) return;
    try {
      await navigator.clipboard.writeText(props.lastCreatedId);
    } catch {
      return;
    }
  }

  function openCommunication(establishmentId?: string) {
    const pendingId = filteredCompliance.find((item) => !item.completed && (item.whatsapp || props.establishments.find((est) => est.id === item.establishment_id)?.phone))?.establishment_id;
    const nextTargetId = establishmentId || props.selectedProfile?.id || pendingId || communicationTargets[0]?.id || "";
    setCommunicationMode("single");
    setBulkTargetIds([]);
    setBulkTargetIndex(0);
    setBulkSentIds([]);
    setGroupCopyStatus("");
    setApiSendStatus("");
    setCommunicationTargetId(nextTargetId);
    setCommunicationOpen(true);
  }

  function openBulkCommunication() {
    setCommunicationMode("bulk");
    setBulkTargetIds(bulkCommunicationTargets);
    setBulkTargetIndex(0);
    setBulkSentIds([]);
    setGroupCopyStatus("");
    setApiSendStatus("");
    setCommunicationTemplate("load_reminder");
    setCommunicationTargetId(bulkCommunicationTargets[0] ?? "");
    setCommunicationOpen(true);
  }

  function openGroupCommunication() {
    setCommunicationMode("group");
    setBulkTargetIds([]);
    setBulkTargetIndex(0);
    setBulkSentIds([]);
    setGroupCopyStatus("");
    setApiSendStatus("");
    setCommunicationTemplate("load_reminder");
    setCommunicationOpen(true);
  }

  function targetHasPhone(establishmentId: string) {
    const establishment = props.establishments.find((item) => item.id === establishmentId);
    return Boolean(establishment?.phone || establishment?.whatsapp);
  }

  function sendAssistedWhatsApp() {
    if (communicationMode === "group") {
      window.open("https://web.whatsapp.com/", "_blank", "noopener,noreferrer");
      return;
    }
    const phone = selectedCommunicationTarget?.phone ?? selectedCommunicationTarget?.whatsapp;
    const url = buildWhatsAppDeepLink(phone, communicationMessage);
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function copyGroupMessage() {
    try {
      await navigator.clipboard.writeText(communicationMessage);
      setGroupCopyStatus("Mensaje copiado. Pegalo en el grupo de WhatsApp.");
    } catch {
      setGroupCopyStatus("No se pudo copiar automaticamente. Selecciona el texto de la vista previa.");
    }
  }

  function goToBulkTarget(offset: number) {
    if (!bulkTotal) return;
    setBulkTargetIndex((current) => Math.min(Math.max(current + offset, 0), bulkTotal - 1));
  }

  function markBulkSentAndContinue() {
    const currentId = bulkTargetIds[bulkTargetIndex];
    if (!currentId) return;
    setBulkSentIds((current) => current.includes(currentId) ? current : [...current, currentId]);
    if (bulkTargetIndex < bulkTotal - 1) {
      setBulkTargetIndex((current) => current + 1);
    }
  }

  async function sendBulkWhatsAppApi() {
    if (!bulkTargetIds.length || apiSending) return;
    if (!selectedApiTemplateName) {
      setApiSendStatus("Para envio masivo por API elegi una plantilla aprobada. El mensaje personalizado queda solo para WhatsApp Web/app.");
      return;
    }
    const confirmed = window.confirm(
      `Vas a enviar ${bulkTotal} mensajes por WhatsApp API.\n\n` +
      `Costo estimado: ${formatMoneyArs(apiEstimatedCost)}.\n\n` +
      "Solo debe confirmarlo un administrador autorizado. ¿Enviar ahora?",
    );
    if (!confirmed) {
      setApiSendStatus("Envio cancelado antes de confirmar.");
      return;
    }
    setApiSending(true);
    setApiSendStatus("Enviando por WhatsApp API...");
    try {
      const response = await api.sendBulkWhatsApp(props.userId, {
        establishment_ids: bulkTargetIds,
        detail: communicationDetail.trim() || "Sin detalle adicional.",
        period_start: props.weekStart,
        confirmed: true,
        template_name: selectedApiTemplateName,
      });
      if (!response.configured) {
        setApiSendStatus("WhatsApp API no esta configurada en el servidor. Carga las credenciales en .env.");
        return;
      }
      setBulkSentIds(response.results.filter((result) => result.ok).map((result) => result.establishment_id));
      setApiSendStatus(
        `API finalizada: ${response.sent} enviados, ${response.failed} fallidos. ` +
        `Costo estimado: ${formatMoneyArs(response.estimated_cost_ars)}.`,
      );
    } catch {
      setApiSendStatus("No se pudo enviar por API. Revisa credenciales, plantilla aprobada o conectividad del backend.");
    } finally {
      setApiSending(false);
    }
  }

  function closeProfileModal() {
    setEditingProfile(false);
    props.onCloseProfile();
  }

  return (
    <section className="admin-layout">
      {canManage && props.selectedProfile ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={closeProfileModal}>
        <section className="panel profile-panel modal-card profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title" onMouseDown={(event) => event.stopPropagation()}>
          <div className="profile-actions">
            <button className="secondary-button back-button" type="button" onClick={closeProfileModal}>
              <ArrowLeft size={18} />
              <span>Volver</span>
            </button>
            <div className="profile-action-group">
              {editingProfile ? (
                <>
                  <button className="primary-button inline-button" type="button" onClick={() => saveProfileEdit(props.selectedProfile!)}>
                    <Save size={18} />
                    <span>Guardar</span>
                  </button>
                  <button className="secondary-button inline-button" type="button" onClick={() => setEditingProfile(false)}>
                    Cancelar
                  </button>
                </>
              ) : (
                <button className="secondary-button inline-button" type="button" onClick={() => startEditingProfile(props.selectedProfile!)}>
                  <Pencil size={18} />
                  <span>Editar</span>
                </button>
              )}
              <button className="secondary-button inline-button danger-button" type="button" onClick={() => props.onDeleteEstablishment(props.selectedProfile!.id)}>
                <Trash2 size={18} />
                <span>Eliminar</span>
              </button>
            </div>
          </div>
          <div className="profile-head">
            <div>
              <p className="eyebrow">Perfil de establecimiento</p>
              <h2 id="profile-modal-title">{props.selectedProfile.accommodation_name ?? props.selectedProfile.establishment_name}</h2>
            </div>
            <div className="profile-id-actions">
              <strong className="profile-id">ID: {props.selectedProfile.id} · HC: {props.selectedProfile.habilitation_number || "Sin informar"}</strong>
              <button
                className="secondary-button inline-button"
                type="button"
                onClick={() => openCommunication(props.selectedProfile!.id)}
                disabled={!props.selectedProfile.phone && !props.selectedProfile.whatsapp}
              >
                <MessageSquareText size={18} />
                <span>Recordar</span>
              </button>
            </div>
          </div>
          {editingProfile ? (
            <div className="edit-grid">
              <label>Número de habilitación<input maxLength={100} value={editHabilitation} onChange={(event) => setEditHabilitation(event.target.value)} /></label>
              <label>Nro. de parcela<input value={editParcelNumber} onChange={(event) => setEditParcelNumber(event.target.value)} /></label>
              <label>Nombre de alojamiento<input value={editAccommodationName} onChange={(event) => setEditAccommodationName(event.target.value)} /></label>
              <label>Direccion<input value={editAddress} onChange={(event) => setEditAddress(event.target.value)} /></label>
              <label>Telefono<input value={editPhone} onChange={(event) => setEditPhone(event.target.value)} /></label>
              <label>
                Tipo de alojamiento
                <select value={editAccommodationType} onChange={(event) => setEditAccommodationType(event.target.value)}>
                  {accommodationTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </label>
              <label>Unidades<input type="number" min="0" value={editUnits} onChange={(event) => setEditUnits(event.target.value)} /></label>
              <label>Plazas<input type="number" min="0" value={editPlaces} onChange={(event) => setEditPlaces(event.target.value)} /></label>
              <label>Fecha de alta<input type="date" value={editRegistrationDate} onChange={(event) => setEditRegistrationDate(event.target.value)} /></label>
              <label>Fecha de baja comercial<input type="date" value={editCommercialClosureDate} onChange={(event) => setEditCommercialClosureDate(event.target.value)} /></label>
              <label>Baja temporal desde<input type="date" value={editTemporaryLeaveStart} onChange={(event) => setEditTemporaryLeaveStart(event.target.value)} /></label>
              <label>Baja temporal hasta<input type="date" value={editTemporaryLeaveEnd} onChange={(event) => setEditTemporaryLeaveEnd(event.target.value)} /></label>
              <section>
                <h4>Historial de bajas temporales</h4>
                <p>Los períodos se conservan al guardar. Bajas consideradas desde el 01/03/2026; el porcentaje cuenta desde el 01/11/2026.</p>
                {editLeaveHistory.map((period, index) => <p key={index}>{period.start} al {period.end}</p>)}
                <label>Inicio histórico<input type="date" value={historyStart} onChange={(event) => setHistoryStart(event.target.value)} /></label>
                <label>Fin histórico<input type="date" min={historyStart} value={historyEnd} onChange={(event) => setHistoryEnd(event.target.value)} /></label>
                <button type="button" disabled={!historyStart || !historyEnd || historyEnd < historyStart} onClick={() => {
                  if (!editLeaveHistory.some(p => p.start === historyStart && p.end === historyEnd)) setEditLeaveHistory([...editLeaveHistory, { start: historyStart, end: historyEnd }]);
                  setHistoryStart(""); setHistoryEnd("");
                }}>Agregar al historial</button>
              </section>
            </div>
          ) : (
            <div className="profile-grid">
              <ProfileField label="Nro. de parcela" value={props.selectedProfile.parcel_number} />
              <ProfileField label="Razon social" value={props.selectedProfile.social_reason} />
              <ProfileField label="Direccion" value={props.selectedProfile.address} />
              <ProfileField label="Barrio" value={props.selectedProfile.neighborhood} />
              <ProfileField label="Telefono" value={props.selectedProfile.phone ?? props.selectedProfile.whatsapp} />
              <ProfileField label="Correo" value={props.selectedProfile.email} />
              <ProfileField label="Tipo de alojamiento" value={props.selectedProfile.accommodation_type} />
              <ProfileField label="Nro. de categoria" value={props.selectedProfile.category_numbers?.join(", ") ?? props.selectedProfile.category_number?.toString()} />
              <ProfileField label="Nro. de habilitacion" value={props.selectedProfile.habilitation_number} />
              <ProfileField label="Nomenclatura" value={props.selectedProfile.nomenclature} />
              <ProfileField label="Unidades habilitadas" value={formatOptionalNumber(props.selectedProfile.units)} />
              <ProfileField label="Plazas habilitadas" value={formatOptionalNumber(props.selectedProfile.places)} />
              <ProfileField label="Fecha de alta" value={props.selectedProfile.registration_date || "Activo desde siempre"} />
              <ProfileField label="Fecha de baja comercial" value={props.selectedProfile.commercial_closure_date} />
              <ProfileField label="Baja temporal" value={formatTemporaryLeave(props.selectedProfile)} />
              <ProfileField label="Historial de bajas temporales" value={props.selectedProfile.temporary_leave_history?.map(p => `${p.start} al ${p.end}`).join("; ") || "Sin bajas históricas registradas"} />
            </div>
          )}
          <div className="table profile-entries-scroll">
            <div className="table-row table-head">
              <span>Dia</span>
              <span>Tipo</span>
              <span>Plazas</span>
              <span>Unidades</span>
            </div>
            {props.selectedProfileEntries.map((entry) => (
              <div className="table-row profile-entry-row" key={entry.id}>
                <span>{entry.week_start}</span>
                <span>{occupancySegmentLabels[(entry.occupancy_segment ?? "general") as OccupancySegment]}</span>
                <strong>{entry.occupied_places}</strong>
                <strong>{entry.occupied_units}</strong>
                <EntryObservation notes={entry.notes} />
              </div>
            ))}
          </div>
        </section>
        </div>
      ) : null}
      {canManage && communicationOpen ? (
        <div className="modal-backdrop communication-backdrop" role="presentation" onMouseDown={() => setCommunicationOpen(false)}>
        <section className="assisted-communication-panel modal-card communication-modal" id="comunicacion-asistida" role="dialog" aria-modal="true" aria-labelledby="communication-modal-title" onMouseDown={(event) => event.stopPropagation()}>
          <div className="assisted-communication-header">
            <strong>
              <MessageCircle size={17} />
              <span id="communication-modal-title">Comunicacion asistida</span>
            </strong>
            <div className="assisted-heading-actions">
              <span>WhatsApp abre el mensaje listo para revisar y enviar</span>
              <button
                className="icon-button"
                type="button"
                title="Cerrar comunicacion"
                aria-label="Cerrar comunicacion"
                onClick={() => setCommunicationOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="assisted-communication-body">
            <aside className="assisted-summary-card">
              <div className="summary-icon">
                <MessageCircle size={24} />
              </div>
              <div>
                <h3>
                  {communicationMode === "group"
                    ? "Mensaje para grupo"
                    : communicationMode === "bulk"
                      ? "Envio masivo asistido"
                      : "Mensaje listo para revisar"}
                </h3>
                <p>
                  {communicationMode === "group"
                    ? "Copias el texto, abris WhatsApp Web y lo pegas en el grupo que corresponda."
                    : communicationMode === "bulk"
                      ? "Podes enviar por WhatsApp API con plantilla aprobada, o abrir WhatsApp Web como respaldo asistido."
                      : "Elegis el motivo, completas el detalle y WhatsApp abre la conversacion con el texto preparado."}
                </p>
              </div>
              {communicationMode === "bulk" ? (
                <div className="bulk-progress-card">
                  <div>
                    <span>Progreso</span>
                    <strong>{bulkSentIds.length}/{bulkTotal}</strong>
                  </div>
                  <div className="bulk-progress-track">
                    <span style={{ width: `${bulkProgress}%` }} />
                  </div>
                  <small>{bulkCurrentNumber ? `Contacto ${bulkCurrentNumber} de ${bulkTotal}` : "No hay pendientes con telefono"}</small>
                  <small>Costo estimado API: {formatMoneyArs(apiEstimatedCost)}</small>
                </div>
              ) : null}
              <div className="assisted-recipient">
                <span>{communicationMode === "group" ? "Destino" : "Destinatario"}</span>
                <strong>
                  {communicationMode === "group"
                    ? "Grupo de WhatsApp"
                    : selectedCommunicationTarget?.accommodation_name ?? selectedCommunicationTarget?.establishment_name ?? "Sin telefono disponible"}
                </strong>
                <small>
                  {communicationMode === "group"
                    ? "El grupo se elige en WhatsApp Web/app"
                    : selectedCommunicationTarget?.phone ?? selectedCommunicationTarget?.whatsapp ?? "Agrega un telefono al perfil"}
                </small>
              </div>
            </aside>
            <div className="assisted-workspace">
              <div className="assisted-form-grid">
                <label>
                  Asunto / plantilla
                  <select value={communicationTemplate} onChange={(event) => setCommunicationTemplate(event.target.value)}>
                    {communicationTemplates.map((template) => (
                      <option key={template.value} value={template.value}>{template.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {communicationMode === "group" ? "Destino WhatsApp" : "Telefono WhatsApp"}
                  {communicationMode === "group" ? (
                    <input value="Copiar y pegar en un grupo" disabled />
                  ) : communicationMode === "bulk" ? (
                    <select
                      value={bulkTargetIds[bulkTargetIndex] ?? ""}
                      onChange={(event) => setBulkTargetIndex(Math.max(bulkTargetIds.indexOf(event.target.value), 0))}
                    >
                      {bulkTargetIds.map((targetId, index) => {
                        const target = props.establishments.find((item) => item.id === targetId);
                        if (!target) return null;
                        return (
                          <option key={target.id} value={target.id}>
                            {index + 1}. {(target.phone ?? target.whatsapp) || "Sin telefono"} - {target.accommodation_name ?? target.establishment_name}
                          </option>
                        );
                      })}
                    </select>
                  ) : communicationTargets.length ? (
                    <select value={selectedCommunicationTarget?.id ?? ""} onChange={(event) => setCommunicationTargetId(event.target.value)}>
                      {communicationTargets.map((target) => (
                        <option key={target.id} value={target.id}>
                          {(target.phone ?? target.whatsapp) || "Sin telefono"} - {target.accommodation_name ?? target.establishment_name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input value="Sin telefono cargado" disabled />
                  )}
                </label>
                <label>
                  Detalle para completar el mensaje
                  <input
                    value={communicationDetail}
                    onChange={(event) => setCommunicationDetail(event.target.value)}
                    placeholder="Ej.: falta cargar unidades / revisar plazas / coordinar respuesta"
                  />
                </label>
              </div>
              <div className="assisted-preview-row">
                <label className="assisted-preview">
                  Vista previa
                  <textarea readOnly value={communicationMessage} />
                </label>
                <div className="assisted-send-area">
                  {communicationMode === "group" ? (
                    <button
                      className="secondary-button whatsapp-copy-button"
                      type="button"
                      onClick={copyGroupMessage}
                    >
                      <Copy size={17} />
                      <span>Copiar mensaje</span>
                    </button>
                  ) : null}
                  <button
                    className="primary-button whatsapp-send-button"
                    type="button"
                    onClick={sendAssistedWhatsApp}
                    disabled={communicationMode !== "group" && !selectedCommunicationTarget}
                  >
                    <MessageCircle size={17} />
                    <span>{communicationMode === "group" ? "Abrir WhatsApp" : "Enviar WhatsApp"}</span>
                  </button>
                  {communicationMode === "group" && groupCopyStatus ? (
                    <p className="group-copy-status">{groupCopyStatus}</p>
                  ) : null}
                  {communicationMode === "bulk" ? (
                    <>
                      <button className="primary-button whatsapp-api-button" type="button" onClick={sendBulkWhatsAppApi} disabled={!bulkTotal || apiSending || !selectedApiTemplateName}>
                        <MessageCircle size={17} />
                        <span>{apiSending ? "Enviando..." : "Enviar masivo por API"}</span>
                      </button>
                      {!selectedApiTemplateName ? (
                        <p className="api-send-status">El envio API solo permite plantillas aprobadas, no mensaje personalizado.</p>
                      ) : null}
                      {apiSendStatus ? <p className="api-send-status">{apiSendStatus}</p> : null}
                      <div className="bulk-actions">
                        <button className="secondary-button" type="button" onClick={() => goToBulkTarget(-1)} disabled={bulkTargetIndex <= 0}>
                          Anterior
                        </button>
                        <button className="primary-button" type="button" onClick={markBulkSentAndContinue} disabled={!selectedCommunicationTarget}>
                          Marcar y seguir
                        </button>
                        <button className="secondary-button" type="button" onClick={() => goToBulkTarget(1)} disabled={bulkTargetIndex >= bulkTotal - 1}>
                          Saltar
                        </button>
                      </div>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </section>
        </div>
      ) : null}
      {canManage ? (
      <section className="admin-command-center">
        <button className={adminView === "dashboard" ? "command-button active" : "command-button"} type="button" onClick={() => setAdminView("dashboard")}>
          <BarChart3 size={22} />
          <span>Dashboard</span>
          <small>Graficos y resumen general</small>
        </button>
        <button className={adminView === "create" ? "command-button active" : "command-button"} type="button" onClick={() => setAdminView("create")}>
          <Plus size={22} />
          <span>Crear</span>
          <small>Alta y lista de establecimientos</small>
        </button>
        <button className={adminView === "compliance" ? "command-button active" : "command-button"} type="button" onClick={() => setAdminView("compliance")}>
          <Users size={22} />
          <span>Cumplimiento</span>
          <small>{pendingCompliance} pendientes</small>
        </button>
        <button className={adminView === "corrections" ? "command-button active" : "command-button"} type="button" onClick={() => setAdminView("corrections")}>
          <AlertTriangle size={22} />
          <span>Correcciones</span>
          <small>{props.correctionRequests.length} pendientes</small>
        </button>
      </section>
      ) : null}

      {adminView === "dashboard" ? (
      <section className="dashboard-view">
        <div className="dashboard-hero">
          <div>
            <p className="eyebrow">Panel de Turismo</p>
            <h2>Dashboard de ocupacion turistica</h2>
            <p>Vista general para seguir participacion, respuestas y ocupacion por tipo de alojamiento.</p>
          </div>
          <div className="dashboard-hero-mark">
            <LogoMark className="dashboard-logo" src="/el-bolson-logo-transparent.png" />
          </div>
        </div>
        <div className="dashboard-metrics">
          {canManage ? (
            <>
              <div className="dashboard-metric-card">
                <span>Establecimientos</span>
                <strong>{props.establishments.length}</strong>
                <small>Total de alojamientos del listado, no solo los que respondieron. {missingPhones} no tienen teléfono ni WhatsApp registrado. Este total no depende del período estadístico.</small>
              </div>
              <div className="dashboard-metric-card green-card">
                <span>Cumplimiento</span>
                <strong>{statsResponseRate}%</strong>
                <small>{statsResponseCount} cargas recibidas de {statsExpectedResponses} esperadas en el período seleccionado, según los períodos activos y las bajas registradas. Porcentaje = recibidas ÷ esperadas × 100, redondeado. No es el porcentaje de alojamientos que respondieron.</small>
              </div>
              <div className="dashboard-metric-card amber-card">
                <span>Pendientes</span>
                <strong>{statsPendingResponses}</strong>
                <small>Cargas que faltan para completar el período seleccionado: {statsExpectedResponses} esperadas menos {statsResponseCount} recibidas (mínimo 0). Un alojamiento puede tener varias pendientes; no son alojamientos distintos.</small>
              </div>
              <div className="dashboard-metric-card blue-card">
                <span>Capacidad habilitada</span>
                <strong>{totalPlaces} plazas</strong>
                <small>{totalPlaces} plazas y {totalUnits} unidades de alojamiento registradas en todo el listado. Es capacidad, no ocupación: no indica turistas alojados ni disponibilidad actual y no se multiplica por los días del período.</small>
              </div>
            </>
          ) : (
            <>
              <div className="dashboard-metric-card">
                <span>Categorias</span>
                <strong>{props.stats.type_rows.length}</strong>
                <small>con lectura estadistica</small>
              </div>
              <div className="dashboard-metric-card green-card">
                <span>Respuestas</span>
                <strong>{statsResponseCount}</strong>
                <small>{statsResponseRate}% de respuesta</small>
              </div>
              <div className="dashboard-metric-card amber-card">
                <span>Esperadas</span>
                <strong>{statsExpectedResponses}</strong>
                <small>{statsPendingResponses} pendientes</small>
              </div>
              <div className="dashboard-metric-card blue-card">
                <span>Periodo</span>
                <strong>{props.stats.weeks}</strong>
                <small>semana{props.stats.weeks === 1 ? "" : "s"} analizada{props.stats.weeks === 1 ? "" : "s"}</small>
              </div>
            </>
          )}
        </div>
      <div className="panel dashboard-stats-panel">
        <div className="panel-header">
          <div className="panel-title">
            <BarChart3 size={21} />
            <h2>Estadisticas</h2>
          </div>
          <span className="count-badge">{props.stats.weeks} semana{props.stats.weeks === 1 ? "" : "s"}</span>
        </div>
        <div className="toolbar">
          <select value={props.period} onChange={(event) => props.onPeriodChange(event.target.value)}>
            <option value="yearly">Anual</option>
            <option value="monthly">Mensual</option>
            <option value="weekend">Fin de semana</option>
            <option value="range">Rango de fechas</option>
          </select>
          <button className="secondary-button" onClick={props.onRefreshStats}>Actualizar</button>
        </div>
        <div className="stats-filter-grid">
          {(props.period === "yearly" || props.period === "monthly") ? (
            <label>
              Ano
              <select value={props.statsYear} onChange={(event) => props.onStatsYearChange(Number(event.target.value))}>
                {yearOptions(props.statsAvailability).map((year) => {
                  const hasData = hasYearData(props.statsAvailability, year);
                  return (
                    <option
                      className={hasData ? undefined : "muted-option"}
                      disabled={!hasData && year !== props.statsYear}
                      key={year}
                      value={year}
                    >
                      {hasData ? year : `${year} - sin datos`}
                    </option>
                  );
                })}
              </select>
            </label>
          ) : null}
          {props.period === "monthly" ? (
            <label>
              Mes
              <select value={props.statsMonth} onChange={(event) => props.onStatsMonthChange(Number(event.target.value))}>
                {monthOptions.map((month) => {
                  const hasData = hasMonthData(props.statsAvailability, props.statsYear, month.value);
                  return (
                    <option
                      className={hasData ? undefined : "muted-option"}
                      disabled={!hasData && month.value !== props.statsMonth}
                      key={month.value}
                      value={month.value}
                    >
                      {hasData ? month.label : `${month.label} - sin datos`}
                    </option>
                  );
                })}
              </select>
            </label>
          ) : null}
          {props.period === "weekend" ? (
            <label>
              Semana
              <input type="date" value={props.statsWeekStart} onChange={(event) => props.onStatsWeekStartChange(event.target.value)} />
            </label>
          ) : null}
          {props.period === "range" ? (
            <>
              <label>
                Desde
                <input type="date" value={props.statsRangeStart} onChange={(event) => props.onStatsRangeStartChange(event.target.value)} />
              </label>
              <label>
                Hasta
                <input type="date" value={props.statsRangeEnd} onChange={(event) => props.onStatsRangeEndChange(event.target.value)} />
              </label>
            </>
          ) : null}
        </div>
        {shouldShowEmptyStats ? (
          <StatsEmptyState
            hasPeriodData={selectedPeriodHasData}
            activeCategories={props.stats.type_rows.length}
          />
        ) : (
          <StatsCharts rows={props.stats.type_rows} />
        )}
      </div>
      </section>
      ) : null}

      {canManage && adminView === "compliance" ? (
      <section className="panel compliance-panel dashboard-section-panel">
        <div className="panel-header">
          <div className="panel-title">
            <Users size={21} />
            <h2>Cumplimiento</h2>
          </div>
          <span className="count-badge">{filteredCompliance.length}/{props.compliance.length}</span>
        </div>
        <div className="compliance-controls">
          <div className="toolbar compliance-toolbar">
            <select value={props.compliancePeriod} onChange={(event) => props.onCompliancePeriodChange(event.target.value)}>
              <option value="week">Semana</option>
              <option value="fortnight">Quincena</option>
              <option value="month">Mes</option>
            </select>
            <select value={complianceStatusFilter} onChange={(event) => setComplianceStatusFilter(event.target.value)}>
              <option value="all">Todos</option>
              <option value="complete">Cumplidos</option>
              <option value="missing">No cumplidos</option>
            </select>
            <input type="date" value={props.weekStart} onChange={(event) => props.onWeekChange(event.target.value)} />
            <button className="secondary-button" onClick={props.onRefreshCompliance}>Revisar</button>
          </div>
          <div className="search-box">
            <Search size={18} />
            <input
              aria-label="Buscar en cumplimiento"
              placeholder="Buscar alojamiento, ID o HC"
              value={complianceSearch}
              onChange={(event) => setComplianceSearch(event.target.value)}
            />
          </div>
          <button className="primary-button reminder-all" type="button" onClick={openBulkCommunication}>
            <MessageSquareText size={18} />
            <span>Recordar pendientes{bulkCommunicationTargets.length ? ` (${bulkCommunicationTargets.length})` : ""}</span>
          </button>
          <button className="secondary-button reminder-all" type="button" onClick={openGroupCommunication}>
            <MessageCircle size={18} />
            <span>Mensaje para grupo</span>
          </button>
        </div>
        <div className="compliance-list scroll-list">
          {filteredCompliance.map((item) => (
            <div className="compliance-item" key={item.establishment_id}>
              <button className="compliance-main clickable-row" type="button" onClick={() => props.onOpenCompliance(item)}>
                <div>
                  <strong>{item.establishment_name}</strong>
                  <small>ID: {item.establishment_id} · HC: {props.establishments.find(est => est.id === item.establishment_id)?.habilitation_number || "Sin informar"}</small>
                  <span>{item.completed ? "Completo" : `Falta: ${formatMissingFields(item.missing_fields)}`}</span>
                </div>
                <span className={item.completed ? "pill ok" : "pill warn"}>
                  {item.completed ? "OK" : "Pendiente"}
                </span>
              </button>
              <button
                className="icon-button compact-icon"
                type="button"
                title="Abrir WhatsApp"
                onClick={() => openCommunication(item.establishment_id)}
                disabled={!targetHasPhone(item.establishment_id)}
              >
                <MessageSquareText size={17} />
              </button>
            </div>
          ))}
        </div>
      </section>
      ) : null}

      {canManage && adminView === "corrections" ? (
      <section className="panel correction-panel dashboard-section-panel">
        <div className="panel-header">
          <div className="panel-title">
            <AlertTriangle size={21} />
            <h2>Alertas de correccion</h2>
          </div>
          <div className="metric-strip">
            <span className="count-badge">{props.correctionRequests.length} pendientes</span>
            <button className="secondary-button inline-button" type="button" onClick={props.onRefreshCorrections}>
              Actualizar
            </button>
          </div>
        </div>
        <div className="correction-list">
          {props.correctionRequests.length ? props.correctionRequests.map((request) => (
            <article className="correction-item" key={request.id}>
              <div className="correction-item-main">
                <div>
                  <strong>{request.establishment_name}</strong>
                  <span>{request.field_label}</span>
                </div>
                <div className="correction-values">
                  <small>Actual</small>
                  <p>{request.current_value || "Sin dato cargado"}</p>
                  <small>Solicitado</small>
                  <p>{request.requested_value}</p>
                </div>
                {request.notes ? <p className="correction-note">{request.notes}</p> : null}
              </div>
              <div className="correction-actions">
                <button className="primary-button inline-button" type="button" onClick={() => props.onReviewCorrectionRequest(request.id, "approved")}>
                  <CheckCircle2 size={17} />
                  <span>Aprobar</span>
                </button>
                <button className="secondary-button inline-button danger-button" type="button" onClick={() => props.onReviewCorrectionRequest(request.id, "rejected")}>
                  <X size={17} />
                  <span>Rechazar</span>
                </button>
              </div>
            </article>
          )) : (
            <div className="empty-list-state">
              <CheckCircle2 size={24} />
              <strong>No hay correcciones pendientes</strong>
            </div>
          )}
        </div>
      </section>
      ) : null}

      {canManage && adminView === "create" ? (
      <section className="panel establishments-panel dashboard-section-panel">
        <div className="panel-header">
          <div className="panel-title">
            <Plus size={21} />
            <h2>Establecimientos</h2>
          </div>
          <div className="metric-strip">
            <span className="count-badge">{filteredEstablishments.length}/{props.establishments.length}</span>
            <span className={missingPhones ? "count-badge warn-badge" : "count-badge ok-badge"}>
              {missingPhones} sin telefono
            </span>
          </div>
        </div>
        <form className="establishment-form" onSubmit={submitEstablishment}>
          <label>Número de habilitación<input maxLength={100} required value={newHabilitation} onChange={(event) => setNewHabilitation(event.target.value)} /></label>
          <label>
            Nro. de parcela
            <input
              placeholder="101"
              value={newParcelNumber}
              onChange={(event) => setNewParcelNumber(event.target.value)}
              required
            />
          </label>
          <label>
            Nombre de alojamiento
            <input
              placeholder="Hotel Centro"
              value={newAccommodationName}
              onChange={(event) => setNewAccommodationName(event.target.value)}
              required
            />
          </label>
          <label>
            Direccion
            <input
              placeholder="Av. Principal 123"
              value={newAddress}
              onChange={(event) => setNewAddress(event.target.value)}
              required
            />
          </label>
          <label>
            Telefono
            <input
              placeholder="+549..."
              value={newPhone}
              onChange={(event) => setNewPhone(event.target.value)}
              required
            />
          </label>
          <label>
            Tipo de alojamiento
            <select value={newAccommodationType} onChange={(event) => setNewAccommodationType(event.target.value)}>
              {accommodationTypes.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
          </label>
          <label>
            Unidades
            <input
              type="number"
              min="0"
              value={newUnits}
              onChange={(event) => setNewUnits(event.target.value)}
            />
          </label>
          <label>
            Plazas
            <input
              type="number"
              min="0"
              value={newPlaces}
              onChange={(event) => setNewPlaces(event.target.value)}
            />
          </label>
          <button className="primary-button" type="submit">
            <Plus size={18} />
            <span>Crear</span>
          </button>
        </form>
        {props.lastCreatedId ? (
          <div className="generated-id">
            <div>
              <span>Habilitación del último establecimiento creado</span>
              <strong>{props.lastCreatedId}</strong>
            </div>
            <button className="icon-button" type="button" onClick={copyLastId} title="Copiar habilitación">
              <Copy size={18} />
            </button>
          </div>
        ) : null}
        <div className="list-toolbar">
          <div className="search-box">
            <Search size={18} />
            <input
              aria-label="Buscar establecimientos"
              placeholder="Buscar por nombre, ID, HC, parcela, direccion o telefono"
              value={establishmentSearch}
              onChange={(event) => setEstablishmentSearch(event.target.value)}
            />
          </div>
        </div>
        <div className="table establishment-table data-list">
          <div className="table-row table-head sticky-head">
            <span>ID / HC</span>
            <span>Parcela</span>
            <span>Alojamiento</span>
            <span>Direccion</span>
            <span>Telefono</span>
            <span>Tipo</span>
            <span>Unid.</span>
            <span>Plazas</span>
          </div>
          {filteredEstablishments.map((item) => (
            <button className="table-row clickable-row" key={item.id} onClick={() => props.onOpenEstablishment(item)}>
              <span>ID: {item.id}<br />HC: {item.habilitation_number || "Sin informar"}</span>
              <span>{item.parcel_number ?? "-"}</span>
              <strong>{item.accommodation_name ?? item.establishment_name}</strong>
              <span>{item.address ?? "-"}</span>
              <span>{item.phone ?? item.whatsapp}</span>
              <span>{item.accommodation_type ?? "-"}</span>
              <span>{formatOptionalNumber(item.units)}</span>
              <span>{formatOptionalNumber(item.places)}</span>
            </button>
          ))}
          {filteredEstablishments.length === 0 ? (
            <div className="empty-state">No hay establecimientos para esa busqueda.</div>
          ) : null}
        </div>
      </section>
      ) : null}
    </section>
  );
}

function ProfileField(props: { label: string; value?: string }) {
  return (
    <div className="profile-field">
      <span>{props.label}</span>
      <strong>{props.value || "-"}</strong>
    </div>
  );
}

function formatTemporaryLeave(establishment: EstablishmentSummary) {
  if (!establishment.temporary_leave_start || !establishment.temporary_leave_end) {
    return undefined;
  }
  return `${establishment.temporary_leave_start} al ${establishment.temporary_leave_end}`;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function downloadCanvas(canvas: HTMLCanvasElement, fileName: string) {
  const link = document.createElement("a");
  link.download = fileName;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

function prepareCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.scale(scale, scale);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.font = "14px Arial";
  context.textBaseline = "middle";
  return { canvas, context };
}

function drawText(context: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number) {
  let value = text;
  while (context.measureText(value).width > maxWidth && value.length > 4) {
    value = `${value.slice(0, -4)}...`;
  }
  context.fillText(value, x, y);
}

function downloadPieChart(rows: TypeStatsRow[], totalResponses: number) {
  const prepared = prepareCanvas(980, 560);
  if (!prepared) return;
  const { canvas, context } = prepared;
  drawPieChartOnCanvas(context, rows, totalResponses, 40, 36);
  downloadCanvas(canvas, "nivel-de-participacion.png");
}

function drawPieChartOnCanvas(
  context: CanvasRenderingContext2D,
  rows: TypeStatsRow[],
  totalResponses: number,
  x: number,
  y: number,
) {
  context.fillStyle = "#18201c";
  context.font = "700 28px Arial";
  context.fillText("Nivel de participacion", x, y + 10);
  context.fillStyle = "#68736b";
  context.font = "700 16px Arial";
  context.fillText(`N=${totalResponses}`, x, y + 44);

  const values = rows.map((row) => row.response_count);
  const total = values.reduce((sum, value) => sum + value, 0);
  const centerX = x + 220;
  const centerY = y + 264;
  const radius = 150;
  let startAngle = -Math.PI / 2;
  if (!total) {
    context.fillStyle = "#eef1ea";
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.fill();
  } else {
    values.forEach((value, index) => {
      const angle = (value / total) * Math.PI * 2;
      context.fillStyle = chartColors[index % chartColors.length];
      context.beginPath();
      context.moveTo(centerX, centerY);
      context.arc(centerX, centerY, radius, startAngle, startAngle + angle);
      context.closePath();
      context.fill();
      startAngle += angle;
    });
  }

  rows.forEach((row, index) => {
    const legendY = y + 134 + index * 42;
    context.fillStyle = chartColors[index % chartColors.length];
    context.fillRect(x + 460, legendY - 7, 14, 14);
    context.fillStyle = "#23323f";
    context.font = "700 15px Arial";
    drawText(context, row.accommodation_type, x + 486, legendY, 250);
    context.fillStyle = "#68736b";
    context.font = "14px Arial";
    context.fillText(`${row.response_count} (${formatPercent(percentFrom(row.response_count, totalResponses))})`, x + 750, legendY);
  });
}

function downloadBarChart(
  title: string,
  subtitle: string,
  rows: TypeStatsRow[],
  value: (row: TypeStatsRow) => number,
  valueLabel: (value: number, row: TypeStatsRow) => string,
) {
  const height = Math.max(340, 130 + rows.length * 44);
  const prepared = prepareCanvas(980, height);
  if (!prepared) return;
  const { canvas, context } = prepared;
  drawBarChartOnCanvas(context, title, subtitle, rows, value, valueLabel, 40, 36, 900, height - 52);
  downloadCanvas(canvas, `${slugify(title)}.png`);
}

function drawBarChartOnCanvas(
  context: CanvasRenderingContext2D,
  title: string,
  subtitle: string,
  rows: TypeStatsRow[],
  value: (row: TypeStatsRow) => number,
  valueLabel: (value: number, row: TypeStatsRow) => string,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  context.fillStyle = "#18201c";
  context.font = "700 28px Arial";
  context.fillText(title, x, y + 10);
  context.fillStyle = "#68736b";
  context.font = "700 16px Arial";
  context.fillText(subtitle, x, y + 44);

  const values = rows.map(value);
  const max = Math.max(...values, 1);
  const labelWidth = 260;
  const valueWidth = 190;
  const barX = x + labelWidth;
  const barWidth = width - labelWidth - valueWidth - 30;
  const rowGap = Math.max(30, Math.min(44, (height - 88) / Math.max(rows.length, 1)));
  rows.forEach((row, index) => {
    const rowY = y + 92 + index * rowGap;
    const current = value(row);
    context.fillStyle = "#23323f";
    context.font = "700 14px Arial";
    drawText(context, row.accommodation_type, x, rowY, labelWidth - 30);
    context.fillStyle = "#e8ece5";
    context.fillRect(barX, rowY - 9, barWidth, 18);
    context.fillStyle = chartColors[index % chartColors.length];
    context.fillRect(barX, rowY - 9, Math.max((current / max) * barWidth, current > 0 ? 8 : 0), 18);
    context.fillStyle = "#23323f";
    context.font = "700 14px Arial";
    context.textAlign = "right";
    context.fillText(valueLabel(current, row), x + width, rowY);
    context.textAlign = "left";
  });
}

function downloadTotalsChart(metrics: Array<{ label: string; value: string; detail?: string }>) {
  const prepared = prepareCanvas(1080, 900);
  if (!prepared) return;
  const { canvas, context } = prepared;
  drawTotalsOnCanvas(context, metrics, 40, 36, 1000);
  downloadCanvas(canvas, "total-general.png");
}

function drawTotalsOnCanvas(
  context: CanvasRenderingContext2D,
  metrics: Array<{ label: string; value: string; detail?: string }>,
  x: number,
  y: number,
  width: number,
) {
  context.fillStyle = "#18201c";
  context.font = "700 28px Arial";
  context.fillText("Total general", x, y + 10);
  context.fillStyle = "#68736b";
  context.font = "700 16px Arial";
  context.fillText("Sobre establecimientos respondientes", x, y + 44);

  metrics.forEach((metric, index) => {
    const top = y + 70 + index * 155;
    context.fillStyle = "#eef5ff";
    context.fillRect(x, top, width, 145);
    context.fillStyle = "#68736b";
    context.font = "700 16px Arial";
    context.fillText(metric.label, x + 14, top + 25);
    context.fillStyle = "#2457a6";
    context.font = "700 28px Arial";
    context.fillText(metric.value, x + 14, top + 59);
    context.fillStyle = "#68736b";
    context.font = "14px Arial";
    let line = "";
    let lineY = top + 84;
    for (const word of (metric.detail ?? "").split(" ")) {
      const next = line ? line + " " + word : word;
      if (context.measureText(next).width > width - 28 && line) {
        context.fillText(line, x + 14, lineY);
        lineY += 19;
        line = word;
      } else { line = next; }
    }
    if (line) context.fillText(line, x + 14, lineY);
  });
}

function downloadAllCharts(rows: TypeStatsRow[], metrics: Array<{ label: string; value: string; detail?: string }>, totalResponses: number) {
  const barCharts = [
    {
      title: "Tasa de respuestas",
      subtitle: "En porcentajes",
      value: (row: TypeStatsRow) => row.response_rate_percent,
      valueLabel: (value: number, row: TypeStatsRow) => `${row.response_count} (${formatPercent(value)})`,
    },
    {
      title: "Cantidad de respuestas",
      subtitle: "En cantidades",
      value: (row: TypeStatsRow) => row.response_count,
      valueLabel: (value: number) => `${Math.round(value)} (${formatPercent(percentFrom(value, totalResponses))})`,
    },
    {
      title: "Porcentaje de ocupacion",
      subtitle: "Plazas ocupadas sobre plazas habilitadas",
      value: (row: TypeStatsRow) => row.occupancy_rate_percent,
      valueLabel: (value: number, row: TypeStatsRow) => `${row.occupied_places} (${formatPercent(value)})`,
    },
    {
      title: "Porcentaje de unidades ocupadas",
      subtitle: "Unidades ocupadas sobre unidades habilitadas",
      value: (row: TypeStatsRow) => row.unit_occupancy_percent,
      valueLabel: (value: number, row: TypeStatsRow) => `${row.occupied_units} (${formatPercent(value)})`,
    },
  ];
  const barChartHeights = barCharts.map(() => Math.max(260, 105 + rows.length * 34));
  const totalHeight = 120 + 420 + barChartHeights.reduce((sum, height) => sum + height + 28, 0) + 900;
  const prepared = prepareCanvas(1200, totalHeight);
  if (!prepared) return;
  const { canvas, context } = prepared;

  context.fillStyle = "#18201c";
  context.font = "700 32px Arial";
  context.fillText("Estadisticas de ocupacion", 40, 46);
  context.fillStyle = "#68736b";
  context.font = "700 16px Arial";
  context.fillText("Graficos exportados desde el panel admin", 40, 82);

  let offsetY = 120;
  drawPieChartOnCanvas(context, rows, totalResponses, 40, offsetY);
  offsetY += 420;

  barCharts.forEach((chart, index) => {
    const chartHeight = barChartHeights[index];
    drawBarChartOnCanvas(context, chart.title, chart.subtitle, rows, chart.value, chart.valueLabel, 40, offsetY, 1120, chartHeight);
    offsetY += chartHeight + 28;
  });

  drawTotalsOnCanvas(context, metrics, 40, offsetY, 1120);
  downloadCanvas(canvas, "estadisticas-completas.png");
}

function DownloadChartButton(props: { onDownload: () => void }) {
  return (
    <button className="icon-button compact-icon download-chart-button" type="button" title="Descargar gráfico" onClick={props.onDownload}>
      <Download size={16} />
    </button>
  );
}

function StatsEmptyState(props: { hasPeriodData: boolean; activeCategories: number }) {
  return (
    <div className="stats-empty-state">
      <div className="stats-empty-icon">
        <BarChart3 size={28} />
      </div>
      <div>
        <p className="eyebrow">Estadisticas sin respuestas</p>
        <h3>{props.hasPeriodData ? "Todavia no hay ocupacion cargada" : "No hay periodo con ocupacion cargada"}</h3>
        <p>
          La base actual contiene el padron oficial del Excel Mora, categorias, capacidad y bajas temporales.
          Los graficos se completan cuando los establecimientos cargan plazas y unidades ocupadas.
        </p>
        <div className="stats-empty-facts">
          <span>{props.activeCategories} categorias activas en este periodo</span>
          <span>Campings participan solo de diciembre a marzo</span>
          <span>Las bajas temporales se excluyen del porcentaje de cumplimiento diario</span>
        </div>
      </div>
    </div>
  );
}

function StatsCharts(props: { rows: TypeStatsRow[] }) {
  const rows = props.rows;
  const [activePieIndex, setActivePieIndex] = useState(0);
  const pieRows = useMemo(() => {
    const sortedRows = [...rows].sort((a, b) => b.response_count - a.response_count);
    if (sortedRows.length <= 8) return sortedRows;
    const visibleRows = sortedRows.slice(0, 7);
    const otherRows = sortedRows.slice(7);
    const other = otherRows.reduce<TypeStatsRow>((acc, row) => ({
      accommodation_type: "Otros alojamientos",
      establishments: acc.establishments + row.establishments,
      participant_establishments: acc.participant_establishments + row.participant_establishments,
      participation_percent: 0,
      expected_responses: acc.expected_responses + row.expected_responses,
      response_count: acc.response_count + row.response_count,
      missing_responses: acc.missing_responses + row.missing_responses,
      response_rate_percent: 0,
      occupied_places: acc.occupied_places + row.occupied_places,
      available_places: acc.available_places + row.available_places,
      respondent_available_places: acc.respondent_available_places + row.respondent_available_places,
      occupancy_rate_percent: 0,
      occupied_units: acc.occupied_units + row.occupied_units,
      available_units: acc.available_units + row.available_units,
      respondent_available_units: acc.respondent_available_units + row.respondent_available_units,
      unit_occupancy_percent: 0,
    }), {
      accommodation_type: "Otros alojamientos",
      establishments: 0,
      participant_establishments: 0,
      participation_percent: 0,
      expected_responses: 0,
      response_count: 0,
      missing_responses: 0,
      response_rate_percent: 0,
      occupied_places: 0,
      available_places: 0,
      respondent_available_places: 0,
      occupancy_rate_percent: 0,
      occupied_units: 0,
      available_units: 0,
      respondent_available_units: 0,
      unit_occupancy_percent: 0,
    });
    return [...visibleRows, {
      ...other,
      participation_percent: percentFrom(other.participant_establishments, other.establishments),
      response_rate_percent: percentFrom(other.response_count, other.expected_responses),
      occupancy_rate_percent: percentFrom(other.occupied_places, other.respondent_available_places),
      unit_occupancy_percent: percentFrom(other.occupied_units, other.respondent_available_units),
    }];
  }, [rows]);
  const totalResponses = rows.reduce((sum, row) => sum + row.response_count, 0);
  const totalExpectedResponses = rows.reduce((sum, row) => sum + row.expected_responses, 0);
  const totalEstablishments = rows.reduce((sum, row) => sum + row.establishments, 0);
  const totalParticipantEstablishments = rows.reduce((sum, row) => sum + row.participant_establishments, 0);
  const totalOccupiedPlaces = rows.reduce((sum, row) => sum + row.occupied_places, 0);
  const totalRespondentPlaces = rows.reduce((sum, row) => sum + row.respondent_available_places, 0);
  const totalOccupiedUnits = rows.reduce((sum, row) => sum + row.occupied_units, 0);
  const totalRespondentUnits = rows.reduce((sum, row) => sum + row.respondent_available_units, 0);
  const totalMetrics = [
    { label: "Alojamientos que respondieron", value: `${totalParticipantEstablishments}/${totalEstablishments}`, detail: `${totalParticipantEstablishments} alojamientos enviaron al menos una carga, de ${totalEstablishments} alojamientos activos en el período. Cada alojamiento se cuenta una sola vez.` },
    { label: "Cumplimiento de cargas", value: formatPercent(percentFrom(totalResponses, totalExpectedResponses)), detail: `${totalResponses} cargas recibidas de ${totalExpectedResponses} esperadas según los períodos activos de cada alojamiento, descontando las bajas registradas. Porcentaje = recibidas ÷ esperadas × 100.` },
    { label: "Cargas recibidas", value: String(totalResponses), detail: "Registros de ocupación enviados en el período seleccionado. Un alojamiento puede aportar varias cargas; no es la cantidad de alojamientos ni de turistas." },
    {
      label: "Tasa ocupacion plazas",
      value: formatPercent(percentFrom(totalOccupiedPlaces, totalRespondentPlaces)),
      detail: `${totalOccupiedPlaces} plazas ocupadas sumadas en las cargas, sobre ${totalRespondentPlaces} plazas de capacidad acumulada de quienes respondieron (capacidad × períodos activos). No son personas únicas. Porcentaje = ocupadas ÷ capacidad acumulada × 100.`,
    },
    {
      label: "Tasa ocupacion unidades",
      value: formatPercent(percentFrom(totalOccupiedUnits, totalRespondentUnits)),
      detail: `${totalOccupiedUnits} unidades ocupadas sumadas en las cargas, sobre ${totalRespondentUnits} unidades de capacidad acumulada de quienes respondieron (capacidad × períodos activos). No son unidades distintas. Porcentaje = ocupadas ÷ capacidad acumulada × 100.`,
    },
  ];
  const activePieRow = pieRows[activePieIndex] ?? pieRows[0];
  const activePiePercent = activePieRow ? percentFrom(activePieRow.response_count, totalResponses) : 0;
  const pieRadius = 78;
  const pieCircumference = 2 * Math.PI * pieRadius;
  let pieOffset = 0;

  return (
    <div className="stats-charts">
      <button className="secondary-button download-all-button" type="button" onClick={() => downloadAllCharts(rows, totalMetrics, totalResponses)}>
        <Download size={17} />
        <span>Descargar todo</span>
      </button>
      <div className="chart-card participation-chart">
        <div className="chart-heading">
          <h3>Nivel de participacion</h3>
          <div className="chart-heading-actions">
            <span>N={totalResponses}</span>
            <DownloadChartButton onDownload={() => downloadPieChart(rows, totalResponses)} />
          </div>
        </div>
        <div className="participation-summary">
          <strong>{pieRows.length}</strong>
          <span>{rows.length > pieRows.length ? `categorias visibles de ${rows.length} totales` : "categorias de alojamiento"}</span>
        </div>
        <div className="pie-wrap">
          <div className="pie-chart-shell" aria-label="Participacion por tipo de alojamiento">
            <svg className="pie-chart-svg" viewBox="0 0 200 200" role="img">
              <circle className="pie-empty-ring" cx="100" cy="100" r={pieRadius} />
              {totalResponses ? pieRows.map((row, index) => {
                const segmentLength = (row.response_count / totalResponses) * pieCircumference;
                const segmentOffset = pieOffset;
                pieOffset += segmentLength;
                return (
                  <circle
                    className={index === activePieIndex ? "pie-segment active" : "pie-segment"}
                    cx="100"
                    cy="100"
                    key={row.accommodation_type}
                    r={pieRadius}
                    stroke={chartColors[index % chartColors.length]}
                    strokeDasharray={`${segmentLength} ${pieCircumference - segmentLength}`}
                    strokeDashoffset={-segmentOffset}
                    onMouseEnter={() => setActivePieIndex(index)}
                    onClick={() => setActivePieIndex(index)}
                  />
                );
              }) : null}
            </svg>
            <div className="pie-center">
              <span>{activePieRow?.accommodation_type ?? "Sin datos"}</span>
              <strong>{activePieRow ? formatPercent(activePiePercent) : "0%"}</strong>
              <small>{activePieRow?.response_count ?? 0} respuestas</small>
            </div>
          </div>
          <div className="chart-legend">
            {pieRows.map((row, index) => (
              <button
                className={index === activePieIndex ? "legend-button active" : "legend-button"}
                key={row.accommodation_type}
                type="button"
                onClick={() => setActivePieIndex(index)}
                onMouseEnter={() => setActivePieIndex(index)}
              >
                <span className="legend-dot" style={{ background: chartColors[index % chartColors.length] }} />
                <strong>{row.accommodation_type}</strong>
                <span>{row.response_count} ({formatPercent(percentFrom(row.response_count, totalResponses))})</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <BarChart
        title="Tasa de respuestas"
        subtitle="En porcentajes"
        rows={rows}
        value={(row) => row.response_rate_percent}
        valueLabel={(value, row) => `${row.response_count} (${formatPercent(value)})`}
      />
      <BarChart
        title="Cantidad de respuestas"
        subtitle="En cantidades"
        rows={rows}
        value={(row) => row.response_count}
        valueLabel={(value) => `${Math.round(value)} (${formatPercent(percentFrom(value, totalResponses))})`}
      />
      <BarChart
        title="Porcentaje de ocupacion"
        subtitle="Plazas ocupadas sobre plazas habilitadas"
        rows={rows}
        value={(row) => row.occupancy_rate_percent}
        valueLabel={(value, row) => `${row.occupied_places} (${formatPercent(value)})`}
      />
      <BarChart
        title="Porcentaje de unidades ocupadas"
        subtitle="Unidades ocupadas sobre unidades habilitadas"
        rows={rows}
        value={(row) => row.unit_occupancy_percent}
        valueLabel={(value, row) => `${row.occupied_units} (${formatPercent(value)})`}
      />
      <div className="chart-card totals-card">
        <div className="chart-heading">
          <h3>Total general</h3>
          <div className="chart-heading-actions">
            <span>Período seleccionado · ver la base de cálculo de cada indicador</span>
            <DownloadChartButton onDownload={() => downloadTotalsChart(totalMetrics)} />
          </div>
        </div>
        <div className="totals-grid">
          {totalMetrics.map((metric) => <TotalMetric key={metric.label} {...metric} />)}
        </div>
      </div>
    </div>
  );
}

function TotalMetric(props: { label: string; value: string; detail?: string }) {
  return (
    <div className="total-metric">
      <span>{props.label}</span>
      <strong>{props.value}</strong>
      {props.detail ? <small>{props.detail}</small> : null}
    </div>
  );
}

function BarChart(props: {
  title: string;
  subtitle: string;
  rows: TypeStatsRow[];
  value: (row: TypeStatsRow) => number;
  valueLabel: (value: number, row: TypeStatsRow) => string;
}) {
  const sortedRows = useMemo(
    () => [...props.rows].sort((a, b) => props.value(b) - props.value(a)),
    [props],
  );
  const values = sortedRows.map(props.value);
  const max = Math.max(...values, 1);

  return (
    <div className="chart-card">
      <div className="chart-heading">
        <h3>{props.title}</h3>
        <div className="chart-heading-actions">
          <span>{props.subtitle} · {sortedRows.length} categorias</span>
          <DownloadChartButton onDownload={() => downloadBarChart(props.title, props.subtitle, props.rows, props.value, props.valueLabel)} />
        </div>
      </div>
      <div className="bar-chart">
        {sortedRows.map((row, index) => {
          const value = props.value(row);
          return (
            <div className="bar-row" key={row.accommodation_type}>
              <span className="bar-label">{row.accommodation_type}</span>
              <div className="bar-track">
                <span
                  className="bar-fill"
                  style={{
                    width: `${Math.max((value / max) * 100, value > 0 ? 2 : 0)}%`,
                    background: chartColors[index % chartColors.length],
                  }}
                />
              </div>
              <strong>{props.valueLabel(value, row)}</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function buildPieGradient(values: number[]) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total) {
    return "#eef1ea";
  }

  let start = 0;
  const segments = values.map((value, index) => {
    const end = start + (value / total) * 100;
    const segment = `${chartColors[index % chartColors.length]} ${start}% ${end}%`;
    start = end;
    return segment;
  });
  return `conic-gradient(${segments.join(", ")})`;
}

function formatPercent(value: number) {
  return `${value.toFixed(2)}%`;
}

function percentFrom(value: number, total: number) {
  return total ? (value / total) * 100 : 0;
}

function formatOptionalNumber(value?: number) {
  return typeof value === "number" ? String(value) : "-";
}

function formatEditNumber(value?: number) {
  return typeof value === "number" ? String(value) : "";
}

function parseOptionalNumber(value: string) {
  const trimmed = value.trim();
  return trimmed ? Number(trimmed) : undefined;
}
