// client-web/src/services/api.js

// Normaliza la base: por defecto /api y sin barra al final
const API_URL = String(import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");

/** Helpers de auth **/
function getToken() {
  return localStorage.getItem("token");
}

function authHeaders() {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Helper fetch con manejo de errores y respuestas no-JSON.
 * Evita el "Unexpected token '<', '<!DOCTYPE'... is not valid JSON"
 */
async function request(path, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body,
  });

  // Detectar tipo de contenido
  const ctype = res.headers.get("content-type") || "";

  // Si viene JSON lo parseamos, si no, tomamos texto (posible HTML)
  const payload = ctype.includes("application/json")
    ? await res.json().catch(() => ({}))
    : await res.text().catch(() => "");

  if (!res.ok) {
    // Mensaje amigable si nos llegó HTML o texto
    const snippet =
      typeof payload === "string"
        ? payload.slice(0, 200).replace(/\s+/g, " ")
        : payload?.error || JSON.stringify(payload);

    throw new Error(
      payload?.error ||
        `HTTP ${res.status} - ${res.statusText || "Error"}${
          snippet ? ` | ${snippet}` : ""
        }`
    );
  }

  return payload;
}

/* ================== AUTH ================== */

export async function login(username, password) {
  const data = await request(`/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });

  if (data?.token) {
    localStorage.setItem("token", data.token);
    if (data.role) localStorage.setItem("role", data.role);
    if (data.branchId) localStorage.setItem("branchId", data.branchId || "sucursal-1");
  }

  return data; // { token, role, branchId }
}

/* ================== CLIENTE ================== */

export async function createTicket(payload) {
  const data = await request(`/tickets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return data.ticket;
}

/* ================== CAJERO / ADMIN ================== */

export async function nextTicket({ branchId, serviceType }) {
  const data = await request(`/tickets/next`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ branchId, serviceType }),
  });

  return {
    ticket: data.ticket || null,
    message: data.message,
  };
}

export async function serveTicket(ticketId) {
  const data = await request(`/tickets/${encodeURIComponent(ticketId)}/serve`, {
    method: "POST",
    headers: { ...authHeaders() },
  });
  return data.ticket;
}

export async function doneTicket(ticketId) {
  const data = await request(`/tickets/${encodeURIComponent(ticketId)}/done`, {
    method: "POST",
    headers: { ...authHeaders() },
  });
  return data.ticket;
}

export async function cancelTicket(ticketId) {
  const data = await request(`/tickets/${encodeURIComponent(ticketId)}/cancel`, {
    method: "POST",
    headers: { ...authHeaders() },
  });
  return data.ticket;
}

/* ================== HISTORIAL ================== */

export async function getTicketHistory(ticketId) {
  const data = await request(`/tickets/${encodeURIComponent(ticketId)}/history`, {
    headers: { ...authHeaders() },
  });
  return data;
}

/* ================== COLA DE PENDIENTES ================== */

export async function getPendingTickets({ branchId, serviceType }) {
  const params = new URLSearchParams();
  if (branchId) params.append("branchId", branchId);
  if (serviceType) params.append("serviceType", serviceType);

  const data = await request(`/tickets/pending?${params.toString()}`, {
    headers: { ...authHeaders() },
  });

  if (Array.isArray(data)) return data;
  if (Array.isArray(data.pending)) return data.pending;
  if (Array.isArray(data.tickets)) return data.tickets;
  return [];
}

/* ================== ADMIN: STATS ================== */

export async function getStats() {
  const data = await request(`/stats`, {
    headers: { ...authHeaders() },
  });
  return data;
}
