require('dotenv').config();
const express = require('express');
const morgan = require('morgan');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const redis = require('./redisClient');

const app = express();
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

const PORT = process.env.PORT || process.env.SERVICE_TURNOS_PORT || 4001;

// 🔸 Crear servidor HTTP + Socket.IO
const server = http.createServer(app);
const io = new Server(server, { 
  cors: {
    origin: '*',
  },
});

// 🔸 Evento base para nuevas conexiones
io.on('connection', (socket) => {
  console.log('Cliente conectado a WebSocket:', socket.id);

  socket.on('disconnect', () => {
    console.log('Cliente desconectado:', socket.id);
  });
});

// 🔹 Emitir evento general a todos los clientes
const broadcast = (event, data) => io.emit(event, data);

// ────────────────────────────────
//          ENDPOINTS HTTP
// ────────────────────────────────

// Health check
app.get('/health', async (req, res) => {
  try {
    await redis.ping();
    res.json({ status: 'ok', service: 'service-turnos' });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// Crear turno
app.post('/tickets', async (req, res) => {
  const { branchId, serviceType = 'general', priority = 0 } = req.body;

  if (!branchId || !serviceType) {
    return res.status(400).json({ error: 'branchId y serviceType requeridos' });
  }

  const code = `${serviceType[0].toUpperCase()}${Date.now().toString().slice(-4)}`;
  const ticketId = `t_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;

  const ticket = {
    id: ticketId,
    code,
    branchId,
    serviceType,
    priority,
    status: 'waiting',
    createdAt: new Date().toISOString(),
  };

  const queueKey = `queue:${branchId}:${serviceType}`;
  const ticketKey = `ticket:${ticketId}`;

  try {
    await redis.rpush(queueKey, JSON.stringify(ticket));
    await redis.set(ticketKey, JSON.stringify(ticket));

    // 🔸 Emitir evento de nuevo turno
    broadcast('ticket:new', ticket);

    res.status(201).json({ ticket });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al encolar turno' });
  }
});

// Obtener siguiente turno (para cajero)
app.post('/tickets/next', async (req, res) => {
  const { branchId, serviceType = 'general' } = req.body;
  if (!branchId) return res.status(400).json({ error: 'branchId requerido' });

  const queueKey = `queue:${branchId}:${serviceType}`;

  try {
    const raw = await redis.lpop(queueKey);
    if (!raw) {
      return res.json({ ticket: null, message: 'No hay turnos en espera' });
    }

    const ticket = JSON.parse(raw);
    ticket.status = 'calling';
    ticket.calledAt = new Date().toISOString();

    await redis.set(`ticket:${ticket.id}`, JSON.stringify(ticket));

    // 🔸 Emitir evento de turno llamado
    broadcast('ticket:calling', ticket);

    res.json({ ticket });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener siguiente turno' });
  }
});

// Marcar turno en atención (serving)
app.post('/tickets/:id/serve', async (req, res) => {
  const { id } = req.params;
  const ticketKey = `ticket:${id}`;

  try {
    const raw = await redis.get(ticketKey);
    if (!raw) return res.status(404).json({ error: 'Turno no encontrado' });

    const ticket = JSON.parse(raw);
    ticket.status = 'serving';
    ticket.servedAt = new Date().toISOString();

    await redis.set(ticketKey, JSON.stringify(ticket));

    broadcast('ticket:serving', ticket);
    res.json({ ticket });
  } catch (err) {
    res.status(500).json({ error: 'Error al marcar turno como en servicio' });
  }
});

// Marcar turno terminado (finish)
app.post('/tickets/:id/finish', async (req, res) => {
  const { id } = req.params;
  const ticketKey = `ticket:${id}`;

  try {
    const raw = await redis.get(ticketKey);
    if (!raw) return res.status(404).json({ error: 'Turno no encontrado' });

    const ticket = JSON.parse(raw);
    ticket.status = 'done';
    ticket.finishedAt = new Date().toISOString();

    await redis.set(ticketKey, JSON.stringify(ticket));

    broadcast('ticket:done', ticket);
    res.json({ ticket });
  } catch (err) {
    res.status(500).json({ error: 'Error al marcar turno finalizado' });
  }
});

// Cancelar turno (sacándolo de la cola si seguía esperando)
app.post('/tickets/:id/cancel', async (req, res) => {
  const { id } = req.params;
  const ticketKey = `ticket:${id}`;

  try {
    const raw = await redis.get(ticketKey);
    if (!raw) {
      return res.status(404).json({ error: 'Turno no encontrado' });
    }

    const ticket = JSON.parse(raw);

    // Si estaba en espera, eliminarlo de la cola correspondiente
    if (ticket.status === 'waiting') {
      const queueKey = `queue:${ticket.branchId}:${ticket.serviceType || 'general'}`;
      const items = await redis.lrange(queueKey, 0, -1);

      for (const item of items) {
        try {
          const parsed = JSON.parse(item);
          if (parsed.id === ticket.id) {
            await redis.lrem(queueKey, 1, item);
            break;
          }
        } catch (e) {
          console.error('Error parseando item de cola al cancelar:', e.message);
        }
      }
    }

    ticket.status = 'cancelled';
    ticket.cancelledAt = new Date().toISOString();

    await redis.set(ticketKey, JSON.stringify(ticket));

    broadcast('ticket:cancelled', ticket);

    return res.json({ ticket });
  } catch (err) {
    console.error('Error al cancelar turno', err);
    return res.status(500).json({ error: 'Error al cancelar turno' });
  }
});

/**
 * Obtener tickets pendientes en la cola
 * GET /tickets/pending?branchId=&serviceType=
 * ⚠️ IMPORTANTE: esta ruta VA ANTES de /tickets/:id
 */
app.get('/tickets/pending', async (req, res) => {
  const { branchId, serviceType } = req.query;

  if (!branchId) {
    return res.status(400).json({ error: 'branchId requerido' });
  }

  try {
    let tickets = [];

    if (serviceType) {
      const queueKey = `queue:${branchId}:${serviceType}`;
      const rawList = await redis.lrange(queueKey, 0, -1);
      tickets = rawList.map((r) => JSON.parse(r));
    } else {
      // Si no mandan serviceType, unir todas las colas de esa sucursal
      const keys = await redis.keys(`queue:${branchId}:*`);
      for (const key of keys) {
        const rawList = await redis.lrange(key, 0, -1);
        tickets.push(...rawList.map((r) => JSON.parse(r)));
      }
    }

    return res.json({ tickets });
  } catch (err) {
    console.error('Error leyendo pendientes:', err);
    return res
      .status(500)
      .json({ error: 'Error obteniendo tickets pendientes' });
  }
});

// Consultar ticket (DEBE ir al final, después de /pending)
app.get('/tickets/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const raw = await redis.get(`ticket:${id}`);
    if (!raw) return res.status(404).json({ error: 'Turno no encontrado' });
    res.json({ ticket: JSON.parse(raw) });
  } catch (err) {
    res.status(500).json({ error: 'Error al consultar turno' });
  }
});

server.listen(PORT, () => {
  console.log(`service-turnos + WebSocket en puerto ${PORT}`);
});
