import { useEffect, useState } from "react";
import {
  login,
  createTicket,
  nextTicket,
  serveTicket,
  doneTicket,
  cancelTicket,
  getStats,
  getTicketHistory,
  getPendingTickets,
} from "./services/api";
import socket from "./services/socket";
import "./App.css";

import {
  Routes,
  Route,
  Link,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

function App() {
  const location = useLocation();
  const navigate = useNavigate();

  const [calledTickets, setCalledTickets] = useState([]);
  const [clienteTicket, setClienteTicket] = useState(null);

  // Auth / contexto global
  const [token, setToken] = useState(null);
  const [role, setRole] = useState(null);
  const [branchId, setBranchId] = useState(null);

  // Flujo cajero (ticket actual)
  const [currentTicket, setCurrentTicket] = useState(null);
  const [serviceType, setServiceType] = useState("general");

  // Stats admin
  const [stats, setStats] = useState([]);

  // ───────────── Rehidratar sesión desde localStorage ─────────────
  useEffect(() => {
    const savedToken = localStorage.getItem("token");
    const savedRole = localStorage.getItem("role");
    const savedBranch = localStorage.getItem("branchId");
    if (savedToken) {
      setToken(savedToken);
      setRole(savedRole || null);
      setBranchId(savedBranch || "sucursal-1");
    }
  }, []);

  // ───────────── WebSockets: pantalla pública / eventos globales ─────────────
  useEffect(() => {
    const upsertCalled = (ticket) => {
      setCalledTickets((prev) => {
        const filtered = prev.filter((t) => t.id !== ticket.id);
        return [ticket, ...filtered].slice(0, 15);
      });
    };

    const onNew = (ticket) => {
      console.log("ticket:new", ticket);
    };

    const onCalling = (ticket) => {
      console.log("ticket:calling", ticket);
      upsertCalled(ticket);
    };

    const onServing = (ticket) => {
      console.log("ticket:serving", ticket);
      upsertCalled(ticket);
    };

    const onDone = (ticket) => {
      console.log("ticket:done", ticket);
      upsertCalled(ticket);
    };

    const onCancelled = (ticket) => {
      console.log("ticket:cancelled", ticket);
      setCalledTickets((prev) => prev.filter((t) => t.id !== ticket.id));
    };

    socket.on("ticket:new", onNew);
    socket.on("ticket:calling", onCalling);
    socket.on("ticket:serving", onServing);
    socket.on("ticket:done", onDone);
    socket.on("ticket:cancelled", onCancelled);

    return () => {
      socket.off("ticket:new", onNew);
      socket.off("ticket:calling", onCalling);
      socket.off("ticket:serving", onServing);
      socket.off("ticket:done", onDone);
      socket.off("ticket:cancelled", onCancelled);
    };
  }, []);

  // ───────────── Logout global ─────────────
  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    localStorage.removeItem("branchId");
    setToken(null);
    setRole(null);
    setBranchId(null);
    setCurrentTicket(null);
    navigate("/", { replace: true });
  };

  // ───────────── Rutas protegidas ─────────────
  const ProtectedRoute = ({ allowedRoles, children }) => {
    if (!token) {
      return <Navigate to="/login" replace />;
    }
    if (allowedRoles && !allowedRoles.includes(role)) {
      return <Navigate to="/login" replace />;
    }
    return children;
  };

  // ================== VISTAS ==================

  // ───────────── Login centralizado ─────────────
  const LoginView = () => {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e) => {
      e.preventDefault();
      setError(null);
      setLoading(true);
      try {
        const data = await login(username, password);

        if (!data.token || !data.role) {
          throw new Error("Respuesta de login inválida");
        }

        setToken(data.token);
        setRole(data.role);
        setBranchId(data.branchId || "sucursal-1");
        localStorage.setItem("token", data.token);
        localStorage.setItem("role", data.role);
        localStorage.setItem("branchId", data.branchId || "sucursal-1");

        if (data.role === "admin") {
          navigate("/admin", { replace: true });
        } else if (data.role === "cajero") {
          navigate("/cajero", { replace: true });
        } else {
          // otros roles (si en el futuro existen)
          navigate("/", { replace: true });
        }
      } catch (err) {
        console.error(err);
        setError(err.message || "Error al iniciar sesión");
      } finally {
        setLoading(false);
      }
    };

    return (
      <div className="card">
        <h2>Iniciar sesión</h2>
        <p className="muted">
          Usa tus credenciales de <strong>cajero</strong> o{" "}
          <strong>administrador</strong>.
        </p>
        <form onSubmit={handleSubmit} className="login-form">
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Usuario"
            autoComplete="username"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Contraseña"
            autoComplete="current-password"
          />
          <button type="submit" disabled={loading}>
            {loading ? "Ingresando..." : "Entrar"}
          </button>
        </form>
        {error && <p className="error">{error}</p>}
      </div>
    );
  };

  // ───────────── Cliente: solicitar turno ─────────────
  const ClienteView = () => {
    const [localBranch, setLocalBranch] = useState("sucursal-1");
    const [localService, setLocalService] = useState("caja");
    const [loading, setLoading] = useState(false);

    const handleSolicitar = async () => {
      setLoading(true);
      try {
        const ticket = await createTicket({
          branchId: localBranch,
          serviceType: localService,
          priority: 0,
        });
        setClienteTicket(ticket);
      } catch (err) {
        console.error(err);
        alert(err.message || "Error creando turno");
      } finally {
        setLoading(false);
      }
    };

    return (
      <div className="card">
        <h2>Cliente - Solicitar turno</h2>

        <label>
          Sucursal:
          <select
            value={localBranch}
            onChange={(e) => setLocalBranch(e.target.value)}
          >
            <option value="sucursal-1">Sucursal 1</option>
            <option value="sucursal-2">Sucursal 2</option>
          </select>
        </label>

        <label>
          Tipo de servicio:
          <select
            value={localService}
            onChange={(e) => setLocalService(e.target.value)}
          >
            <option value="caja">Caja</option>
            <option value="asesoria">Asesoría</option>
            <option value="general">General</option>
          </select>
        </label>

        <button onClick={handleSolicitar} disabled={loading}>
          {loading ? "Creando turno..." : "Solicitar turno"}
        </button>

        {clienteTicket && (
          <div className="ticket-info">
            <p>
              <strong>Tu turno:</strong> {clienteTicket.code}
            </p>
            <p>
              <strong>ID interno:</strong> {clienteTicket.id}
            </p>
            <p>
              <strong>Estado:</strong> {clienteTicket.status}
            </p>
          </div>
        )}
      </div>
    );
  };

  // ───────────── Cajero / Admin: gestión de turnos ─────────────
  const CajeroView = () => {
    const [loading, setLoading] = useState(false);
    const [history, setHistory] = useState([]);
    const [pending, setPending] = useState([]);

    const isCajero = token && (role === "cajero" || role === "admin");

    // Recargar cola de pendientes
    const reloadPending = async (overrideServiceType) => {
      if (!isCajero) return;

      const effectiveBranch =
        branchId || localStorage.getItem("branchId") || "sucursal-1";
      const effectiveService = overrideServiceType ?? serviceType;

      try {
        const list = await getPendingTickets({
          branchId: effectiveBranch,
          serviceType: effectiveService,
        });
        setPending(list);
      } catch (err) {
        console.error("Error recargando cola:", err);
      }
    };

    // Cargar pendientes al montar / cambiar filtros
    useEffect(() => {
      reloadPending();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCajero, serviceType, branchId]);

    const handleNext = async () => {
      if (!isCajero) {
        alert("Debes iniciar sesión como cajero.");
        return;
      }
      try {
        setLoading(true);
        setHistory([]);
        const { ticket, message } = await nextTicket({
          branchId:
            branchId || localStorage.getItem("branchId") || "sucursal-1",
          serviceType,
        });
        if (!ticket) {
          alert(message || "No hay turnos en espera");
          setCurrentTicket(null);
        } else {
          setCurrentTicket(ticket);
        }
        await reloadPending();
      } catch (err) {
        console.error(err);
        alert(err.message || "Error obteniendo siguiente turno");
      } finally {
        setLoading(false);
      }
    };

    const handleServe = async () => {
      if (!isCajero || !currentTicket) {
        alert("No hay ticket seleccionado");
        return;
      }
      try {
        setLoading(true);
        const ticket = await serveTicket(currentTicket.id);
        setCurrentTicket(ticket);
        await reloadPending();
      } catch (err) {
        console.error(err);
        alert(err.message || "Error al marcar en servicio");
      } finally {
        setLoading(false);
      }
    };

    const handleDone = async () => {
      if (!isCajero || !currentTicket) {
        alert("No hay ticket seleccionado");
        return;
      }
      try {
        setLoading(true);
        const ticket = await doneTicket(currentTicket.id);
        console.log("Ticket finalizado", ticket);
        setCurrentTicket(null);
        setHistory([]);
        await reloadPending();
      } catch (err) {
        console.error(err);
        alert(err.message || "Error al finalizar ticket");
      } finally {
        setLoading(false);
      }
    };

    const handleCancel = async () => {
      if (!isCajero || !currentTicket) {
        alert("No hay ticket seleccionado");
        return;
      }
      try {
        setLoading(true);
        const ticket = await cancelTicket(currentTicket.id);
        console.log("Ticket cancelado", ticket);
        setCurrentTicket(null);
        setHistory([]);
        await reloadPending();
      } catch (err) {
        console.error(err);
        alert(err.message || "Error al cancelar ticket");
      } finally {
        setLoading(false);
      }
    };

    const handleHistory = async () => {
      if (!isCajero || !currentTicket) {
        alert("No hay ticket seleccionado");
        return;
      }
      try {
        setLoading(true);
        const data = await getTicketHistory(currentTicket.id);
        setHistory(data.history || []);
      } catch (err) {
        console.error(err);
        alert(err.message || "Error obteniendo historial");
      } finally {
        setLoading(false);
      }
    };

    if (!isCajero) {
      return (
        <div className="card">
          <h2>Cajero - Gestión de turnos</h2>
          <p>
            Debes iniciar sesión como <strong>cajero</strong> o{" "}
            <strong>admin</strong> para usar esta sección.
          </p>
          <Link to="/login" className="btn-link">
            Ir a iniciar sesión
          </Link>
        </div>
      );
    }

    return (
      <div className="card">
        <h2>Cajero - Gestión de turnos</h2>

        <p>
          Sesión: <strong>{role}</strong> · Sucursal{" "}
          <strong>{branchId}</strong>
        </p>

        <label>
          Tipo de servicio:
          <select
            value={serviceType}
            onChange={async (e) => {
              const newType = e.target.value;
              setServiceType(newType);
              await reloadPending(newType);
            }}
          >
            <option value="caja">Caja</option>
            <option value="asesoria">Asesoría</option>
            <option value="general">General</option>
          </select>
        </label>

        <div className="actions">
          <button onClick={handleNext} disabled={loading}>
            {loading ? "Buscando..." : "Llamar siguiente"}
          </button>
          <button
            onClick={handleServe}
            disabled={loading || !currentTicket}
          >
            Marcar en servicio
          </button>
          <button
            onClick={handleDone}
            disabled={loading || !currentTicket}
          >
            Finalizar
          </button>
          <button
            onClick={handleCancel}
            disabled={loading || !currentTicket}
          >
            Cancelar
          </button>
          <button
            onClick={handleHistory}
            disabled={loading || !currentTicket}
          >
            Ver historial
          </button>
        </div>

        {currentTicket && (
          <div className="ticket-info">
            <p>
              <strong>Turno actual:</strong> {currentTicket.code}
            </p>
            <p>
              <strong>ID:</strong> {currentTicket.id}
            </p>
            <p>
              <strong>Estado:</strong> {currentTicket.status}</p>
          </div>
        )}

        <div className="queue">
          <h3>Turnos en espera</h3>
          {pending.length === 0 ? (
            <p>No hay turnos pendientes para este filtro.</p>
          ) : (
            <ul>
              {pending.slice(0, 10).map((t) => {
                const id = t.ticket_id || t.id;
                const service = t.service_type || t.serviceType || "-";
                const created = t.created_at || t.createdAt;
                let time = "-";
                if (created) {
                  try {
                    time = new Date(created).toLocaleTimeString();
                  } catch {
                    time = "-";
                  }
                }
                const priority =
                  t.priority !== undefined && t.priority !== null
                    ? t.priority
                    : 0;

                return (
                  <li key={id}>
                    <strong>{t.code}</strong> · {service} · {time} ·{" "}
                    prioridad {priority}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {history.length > 0 && (
          <div className="history">
            <h3>Historial del ticket</h3>
            <ul>
              {history.map((h, i) => (
                <li key={i}>
                  {h.event_type} -{" "}
                  {new Date(h.created_at).toLocaleString()}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  };

  // ───────────── Pantalla pública avanzada ─────────────
  const PantallaView = () => {
    const ultimo = calledTickets[0];
    const recientes = calledTickets.slice(0, 8);

    return (
      <div className="screen-container">
        <div className="screen-header">
          <h2>Pantalla de llamados</h2>
          <span className="screen-subtitle">
            Mostrando últimos turnos llamados en tiempo real
          </span>
        </div>

        <div className="screen-main">
          {ultimo ? (
            <div className="screen-current">
              <div className="screen-label">Próximo turno</div>
              <div className="screen-code">{ultimo.code}</div>
              <div className="screen-meta">
                <span>Sucursal: {ultimo.branchId}</span>
                <span>Servicio: {ultimo.serviceType}</span>
                <span>Estado: {ultimo.status}</span>
              </div>
            </div>
          ) : (
            <div className="screen-current empty">
              Aún no hay turnos llamados.
            </div>
          )}

          <div className="screen-list">
            <h3>Últimos turnos</h3>
            {recientes.length === 0 ? (
              <p className="muted">Esperando primeros llamados...</p>
            ) : (
              <table className="screen-table">
                <thead>
                  <tr>
                    <th>Turno</th>
                    <th>Sucursal</th>
                    <th>Servicio</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {recientes.map((t) => (
                    <tr key={t.id}>
                      <td className="col-code">{t.code}</td>
                      <td>{t.branchId}</td>
                      <td>{t.serviceType}</td>
                      <td className={`status-${t.status || ""}`}>
                        {t.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ───────────── Admin (usa mismo login y token) ─────────────
  const AdminView = () => {
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);

    const isAdmin = token && role === "admin";

    const loadStats = async () => {
      try {
        setLoading(true);
        const data = await getStats();
        setStats(data.resumen || []);
      } catch (err) {
        console.error(err);
        setError(err.message || "Error obteniendo stats");
      } finally {
        setLoading(false);
      }
    };

    useEffect(() => {
      if (isAdmin) {
        loadStats();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isAdmin]);

    if (!isAdmin) {
      return (
        <div className="card">
          <h2>Panel Administrativo</h2>
          <p>
            Debes iniciar sesión como <strong>administrador</strong> para
            ver las métricas.
          </p>
          <Link to="/login" className="btn-link">
            Ir a iniciar sesión
          </Link>
        </div>
      );
    }

    return (
      <div className="card">
        <h2>Panel Administrativo</h2>

        <button onClick={loadStats} disabled={loading}>
          {loading ? "Actualizando..." : "Actualizar métricas"}
        </button>
        {error && <p className="error">{error}</p>}

        {stats.length === 0 ? (
          <p>No hay datos aún (finaliza algunos turnos).</p>
        ) : (
          <>
            <BarChart
              width={600}
              height={300}
              data={stats}
              style={{ marginTop: "16px" }}
            >
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="branch" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar
                dataKey="promedio_espera"
                name="Espera (s)"
                fill="#82ca9d"
              />
              <Bar
                dataKey="promedio_atencion"
                name="Atención (s)"
                fill="#8884d8"
              />
            </BarChart>

            <ul>
              {stats.map((s) => (
                <li key={s.branch}>
                  <strong>{s.branch}</strong>: {s.total} turnos,{" "}
                  {s.completados} completados, espera promedio{" "}
                  {s.promedio_espera}s, atención promedio{" "}
                  {s.promedio_atencion}s
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  };

  // ───────────── Layout con rutas ─────────────
  const path = location.pathname;

  return (
    <div className="app">
      <header>
        <h1>Sistema de Turnos Bancarios</h1>
        <nav>
          <Link
            to="/cliente"
            className={path === "/" || path === "/cliente" ? "active" : ""}
          >
            Cliente
          </Link>
          <Link
            to="/cajero"
            className={path === "/cajero" ? "active" : ""}
          >
            Cajero
          </Link>
          <Link
            to="/pantalla"
            className={path === "/pantalla" ? "active" : ""}
          >
            Pantalla
          </Link>
          <Link
            to="/admin"
            className={path === "/admin" ? "active" : ""}
          >
            Admin
          </Link>
          <Link
            to="/login"
            className={path === "/login" ? "active" : ""}
          >
            Login
          </Link>

          {token && (
            <button className="logout-btn" onClick={handleLogout}>
              Cerrar sesión
            </button>
          )}
        </nav>
      </header>

      <main>
        <Routes>
          <Route path="/" element={<ClienteView />} />
          <Route path="/cliente" element={<ClienteView />} />
          <Route path="/login" element={<LoginView />} />
          <Route
            path="/cajero"
            element={
              <ProtectedRoute allowedRoles={["cajero", "admin"]}>
                <CajeroView />
              </ProtectedRoute>
            }
          />
          <Route path="/pantalla" element={<PantallaView />} />
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <AdminView />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;

