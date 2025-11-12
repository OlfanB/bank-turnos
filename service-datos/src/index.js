require('dotenv').config();
const express = require('express');
const morgan = require('morgan');
const cors = require('cors');
const pool = require('./db');
const bcrypt = require('bcryptjs'); // 👈 IMPORTANTE

const app = express();
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

const PORT = process.env.PORT || process.env.SERVICE_DATOS_PORT || 4002;


/**
 * Inicializa estructura de BD + usuarios seed
 */
async function initDb() {
  // Tabla de usuarios
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(50) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL, -- 'cliente', 'cajero', 'admin'
      branch_id VARCHAR(50),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Tabla de tickets
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tickets (
      id SERIAL PRIMARY KEY,
      ticket_id VARCHAR(100) UNIQUE,
      code VARCHAR(20),
      branch_id VARCHAR(50),
      service_type VARCHAR(50),
      priority INT,
      status VARCHAR(20),
      created_at TIMESTAMPTZ,
      called_at TIMESTAMPTZ,
      served_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ
    );
  `);

  // Eventos de ticket (histórico)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ticket_events (
      id SERIAL PRIMARY KEY,
      ticket_id VARCHAR(100) NOT NULL,
      event_type VARCHAR(30) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Tabla de estadísticas diarias
  await pool.query(`
    CREATE TABLE IF NOT EXISTS stats_daily (
      id SERIAL PRIMARY KEY,
      date DATE NOT NULL,
      branch_id VARCHAR(50),
      avg_wait_seconds NUMERIC,
      avg_service_seconds NUMERIC,
      tickets_count INT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(date, branch_id)
    );
  `);

  // Usuarios de ejemplo (solo desarrollo) con password "12345" hasheado
  const rawPassword = '12345';
  const passwordHash = await bcrypt.hash(rawPassword, 10);

  await pool.query(
    `
    INSERT INTO users (username, password_hash, role, branch_id)
    VALUES
      ('admin1',  $1, 'admin',   'sucursal-1'),
      ('cajero1', $1, 'cajero',  'sucursal-1'),
      ('cliente1',$1, 'cliente', 'sucursal-1')
    ON CONFLICT (username) DO NOTHING;
    `,
    [passwordHash]
  );

  console.log('Tablas verificadas/creadas + usuarios seed');
}

/**
 * Retry para initDb mientras Postgres arranca
 */
async function start() {
  const MAX_ATTEMPTS = 10;
  let attempt = 1;

  while (attempt <= MAX_ATTEMPTS) {
    try {
      console.log(`Inicializando BD (intento ${attempt})...`);
      await initDb();
      console.log('BD inicializada correctamente ✅');
      break;
    } catch (err) {
      console.error(`Error initDb intento ${attempt}:`, err.message);
      attempt++;
      if (attempt > MAX_ATTEMPTS) {
        console.error('No se pudo inicializar la BD después de varios intentos. Saliendo.');
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 3000)); // espera 3s y reintenta
    }
  }
}

start();

// ---------- Rutas ----------

// Healthcheck
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'service-datos' });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// Crear usuario (uso interno / setup)
app.post('/users', async (req, res) => {
  const { username, passwordHash, role, branchId } = req.body;
  if (!username || !passwordHash || !role) {
    return res.status(400).json({ error: 'Datos incompletos' });
  }
  try {
    await pool.query(
      `INSERT INTO users (username, password_hash, role, branch_id)
       VALUES ($1,$2,$3,$4)`,
      [username, passwordHash, role, branchId || null]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('Error creando usuario', err);
    res.status(500).json({ error: 'Error creando usuario' });
  }
});

// Obtener usuario por username (para login desde el gateway)
app.post('/users/validate', async (req, res) => {
  const { username } = req.body;
  if (!username) return res.status(400).json({ error: 'username requerido' });
  try {
    const { rows } = await pool.query(
      `SELECT id, username, password_hash, role, branch_id
       FROM users
       WHERE username = $1`,
      [username]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Usuario no encontrado' });
    res.json({ user: rows[0] });
  } catch (err) {
    console.error('Error buscando usuario', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// Guardar ticket inicial
app.post('/tickets', async (req, res) => {
  const { ticket } = req.body;
  if (!ticket || !ticket.id) {
    return res.status(400).json({ error: 'ticket inválido' });
  }

  try {
    await pool.query(
      `INSERT INTO tickets (ticket_id, code, branch_id, service_type, priority, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (ticket_id) DO NOTHING`,
      [
        ticket.id,
        ticket.code,
        ticket.branchId,
        ticket.serviceType,
        ticket.priority,
        ticket.status,
        ticket.createdAt
      ]
    );

    await pool.query(
      `INSERT INTO ticket_events (ticket_id, event_type)
       VALUES ($1,$2)`,
      [ticket.id, 'created']
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('Error guardando ticket', err);
    res.status(500).json({ error: 'Error guardando ticket' });
  }
});

// 🆕 Cola de tickets pendientes por sucursal/servicio
app.get('/tickets/pending', async (req, res) => {
  const { branchId, serviceType } = req.query;

  try {
    const params = [];
    let query = `
      SELECT
        ticket_id,
        code,
        branch_id,
        service_type,
        priority,
        status,
        created_at
      FROM tickets
      WHERE status = 'waiting'
    `;

    if (branchId) {
      params.push(branchId);
      query += ` AND branch_id = $${params.length}`;
    }

    if (serviceType) {
      params.push(serviceType);
      query += ` AND service_type = $${params.length}`;
    }

    query += `
      ORDER BY priority DESC, created_at ASC
      LIMIT 100
    `;

    const { rows } = await pool.query(query, params);

    // el gateway / frontend esperan { pending: [...] }
    return res.json({ pending: rows });
  } catch (err) {
    console.error('Error obteniendo pendientes en service-datos:', err.message);
    return res.status(500).json({ error: 'Error obteniendo pendientes' });
  }
});


// Actualizar estado del ticket + registrar evento
app.put('/tickets/:ticketId/status', async (req, res) => {
  const { ticketId } = req.params;
  const { status, calledAt, servedAt, finishedAt, eventType } = req.body;

  try {
    await pool.query(
      `UPDATE tickets
       SET status = COALESCE($1, status),
           called_at = COALESCE($2, called_at),
           served_at = COALESCE($3, served_at),
           finished_at = COALESCE($4, finished_at)
       WHERE ticket_id = $5`,
      [status || null, calledAt || null, servedAt || null, finishedAt || null, ticketId]
    );

    if (eventType) {
      await pool.query(
        `INSERT INTO ticket_events (ticket_id, event_type)
         VALUES ($1,$2)`,
        [ticketId, eventType]
      );
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('Error actualizando ticket', err);
    res.status(500).json({ error: 'Error actualizando ticket' });
  }
});

// Endpoint para que el worker lea estadísticas crudas
app.get('/stats/raw', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM tickets`);
    res.json({ tickets: rows });
  } catch (err) {
    res.status(500).json({ error: 'Error leyendo tickets' });
  }
});

// Tickets pendientes por sucursal / servicio
app.get('/tickets/pending', async (req, res) => {
  try {
    const { branchId, serviceType } = req.query;

    const conditions = [`status = 'waiting'`]; // o 'pending' según lo que use service-turnos
    const params = [];

    if (branchId) {
      params.push(branchId);
      conditions.push(`branch_id = $${params.length}`);
    }

    if (serviceType) {
      params.push(serviceType);
      conditions.push(`service_type = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `
      SELECT
        ticket_id,
        code,
        branch_id,
        service_type,
        priority,
        status,
        created_at
      FROM tickets
      ${where}
      ORDER BY priority DESC, created_at ASC
      `,
      params
    );

    res.json({ pending: rows });
  } catch (err) {
    console.error('Error leyendo tickets pendientes', err);
    res.status(500).json({ error: 'Error leyendo tickets pendientes' });
  }
});

// 🆕 Historial de un ticket (timeline de eventos)
app.get('/tickets/:ticketId/history', async (req, res) => {
  const { ticketId } = req.params;
  try {
    const { rows } = await pool.query(
      `SELECT event_type, created_at
       FROM ticket_events
       WHERE ticket_id = $1
       ORDER BY created_at ASC`,
      [ticketId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'No hay historial para este ticket' });
    }

    res.json({ ticketId, history: rows });
  } catch (err) {
    console.error('Error obteniendo historial', err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// Estadísticas diarias consolidadas desde stats_daily
app.get('/stats/daily', async (req, res) => {
  try {
    const { date } = req.query;
    const today = new Date().toISOString().slice(0, 10);
    const targetDate = date || today;

    const { rows } = await pool.query(
      `
      SELECT
        date,
        branch_id,
        tickets_count,
        avg_wait_seconds,
        avg_service_seconds
      FROM stats_daily
      WHERE date = $1
      ORDER BY branch_id
      `,
      [targetDate]
    );

    return res.json({
      date: targetDate,
      stats: rows,
    });
  } catch (err) {
    console.error('Error leyendo stats_daily:', err.message);
    return res
      .status(500)
      .json({ error: 'Error leyendo estadísticas diarias' });
  }
});

app.listen(PORT, () => {
  console.log(`service-datos running on port ${PORT}`);
});
