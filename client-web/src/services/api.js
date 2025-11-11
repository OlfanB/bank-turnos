// client-web/src/services/api.js

// Usamos la URL del gateway desde env o, por defecto, /api (mismo dominio)
const API_URL = import.meta.env.VITE_API_URL || "/api";

/** Helpers de auth **/
function getToken() {
  return localStorage.getItem("token");
}

function authHeaders() {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/* ================== AUTH ================== */

export async function login(username, password) {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error en login");
  }

  if (data.token) {
    localStorage.setItem("token", data.token);
    if (data.role) localStorage.setItem("role", data.role);
    if (data.branchId)
      localStorage.setItem("branchId", data.branchId || "sucursal-1");
  }

  return data;
}

/* ================== CLIENTE ================== */

export async function createTicket(payload) {
  const res = await fetch(`${API_URL}/tickets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error creando turno");
  }

  return data.ticket;
}

/* ================== CAJERO / ADMIN ================== */

export async function nextTicket({ branchId, serviceType }) {
  const res = await fetch(`${API_URL}/tickets/next`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
    },
    body: JSON.stringify({ branchId, serviceType }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error obteniendo siguiente turno");
  }

  return {
    ticket: data.ticket || null,
    message: data.message,
  };
}

export async function serveTicket(ticketId) {
  const res = await fetch(`${API_URL}/tickets/${ticketId}/serve`, {
    method: "POST",
    headers: {
      ...authHeaders(),
    },
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error al marcar en servicio");
  }

  return data.ticket;
}

export async function doneTicket(ticketId) {
  const res = await fetch(`${API_URL}/tickets/${ticketId}/done`, {
    method: "POST",
    headers: {
      ...authHeaders(),
    },
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error al finalizar ticket");
  }

  return data.ticket;
}

export async function cancelTicket(ticketId) {
  const res = await fetch(`${API_URL}/tickets/${ticketId}/cancel`, {
    method: "POST",
    headers: {
      ...authHeaders(),
    },
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error al cancelar ticket");
  }

  return data.ticket;
}

/* ================== HISTORIAL ================== */

export async function getTicketHistory(ticketId) {
  const res = await fetch(`${API_URL}/tickets/${ticketId}/history`, {
    headers: {
      ...authHeaders(),
    },
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error obteniendo historial");
  }

  return data;
}

/* ================== COLA DE PENDIENTES ================== */

export async function getPendingTickets({ branchId, serviceType }) {
  const params = new URLSearchParams();
  if (branchId) params.append("branchId", branchId);
  if (serviceType) params.append("serviceType", serviceType);

  const res = await fetch(`${API_URL}/tickets/pending?${params.toString()}`, {
    headers: {
      ...authHeaders(),
    },
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error obteniendo cola de pendientes");
  }

  if (Array.isArray(data)) return data;
  if (Array.isArray(data.pending)) return data.pending;
  if (Array.isArray(data.tickets)) return data.tickets;

  return [];
}

/* ================== ADMIN: STATS ================== */

export async function getStats() {
  const res = await fetch(`${API_URL}/stats`, {
    headers: {
      ...authHeaders(),
    },
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Error obteniendo stats");
  }

  return data;
}
