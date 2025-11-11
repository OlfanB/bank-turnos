// api-gateway/src/routes/tickets.js

const express = require('express');
const axios = require('axios');
const auth = require('../middlewares/auth');

const router = express.Router();

const SERVICE_TURNOS_URL =
  process.env.SERVICE_TURNOS_URL || 'http://service-turnos:4001';
const SERVICE_DATOS_URL =
  process.env.SERVICE_DATOS_URL || 'http://service-datos:4002';

/**
 * Crear ticket (PÚBLICO)
 * body: { branchId, serviceType, priority? }
 */
router.post('/', async (req, res) => {
  const { branchId, serviceType, priority = 0 } = req.body;

  if (!branchId || !serviceType) {
    return res
      .status(400)
      .json({ error: 'branchId y serviceType requeridos' });
  }

  try {
    const { data: turnosResp } = await axios.post(
      `${SERVICE_TURNOS_URL}/tickets`,
      { branchId, serviceType, priority }
    );

    const ticket = turnosResp.ticket || turnosResp;

    // Persistir en service-datos (best-effort)
    await axios.post(`${SERVICE_DATOS_URL}/tickets`, { ticket }).catch((err) => {
      console.error(
        'Error persistiendo ticket en service-datos:',
        err.message
      );
    });

    // Emitir evento tiempo real
    const io = req.app.get('io');
    if (io && ticket) {
      io.emit('ticket:new', ticket);
    }

    return res.status(201).json({ ok: true, ticket });
  } catch (err) {
    console.error(
      'Error creando turno:',
      err.response?.data || err.message
    );
    return res.status(500).json({ error: 'Error creando turno' });
  }
});

/**
 * Obtener siguiente ticket para atender
 * - Solo cajero/admin
 * - POST /tickets/next
 */
router.post('/next', auth(['cajero', 'admin']), async (req, res) => {
  const branchId = req.user.branchId || req.body.branchId || 'sucursal-1';
  const { serviceType } = req.body; // opcional

  try {
    const { data } = await axios.post(`${SERVICE_TURNOS_URL}/tickets/next`, {
      branchId,
      serviceType,
    });

    const ticket = data.ticket;
    const io = req.app.get('io');

    if (ticket) {
      // Actualizar en service-datos
      await axios
        .put(`${SERVICE_DATOS_URL}/tickets/${ticket.id}/status`, {
          status: 'calling',
          calledAt: ticket.calledAt || new Date().toISOString(),
          eventType: 'called',
        })
        .catch((err) =>
          console.error(
            'Error update status calling en service-datos:',
            err.message
          )
        );

      // Emitir evento tiempo real
      if (io) {
        io.emit('ticket:calling', ticket);
      }
    }

    return res.json({ ticket, message: data.message });
  } catch (err) {
    console.error(
      'Error obteniendo siguiente turno:',
      err.response?.data || err.message
    );
    return res
      .status(500)
      .json({ error: 'Error obteniendo siguiente turno' });
  }
});

/**
 * Marcar ticket en servicio
 * - POST /tickets/:ticketId/serve
 */
router.post(
  '/:ticketId/serve',
  auth(['cajero', 'admin']),
  async (req, res) => {
    const { ticketId } = req.params;

    try {
      const { data } = await axios.post(
        `${SERVICE_TURNOS_URL}/tickets/${ticketId}/serve`
      );

      const ticket = data.ticket || { id: ticketId };
      const io = req.app.get('io');

      await axios
        .put(`${SERVICE_DATOS_URL}/tickets/${ticket.id}/status`, {
          status: 'serving',
          servedAt: ticket.servedAt || new Date().toISOString(),
          eventType: 'serving',
        })
        .catch((err) =>
          console.error(
            'Error update status serving en service-datos:',
            err.message
          )
        );

      if (io) {
        io.emit('ticket:serving', ticket);
      }

      return res.json({ ok: true, ticket });
    } catch (err) {
      console.error(
        `Error al serve ticket ${ticketId}:`,
        err.response?.data || err.message
      );
      return res.status(500).json({ error: 'Error al serve ticket' });
    }
  }
);

/**
 * Marcar ticket finalizado
 * - POST /tickets/:ticketId/done
 *   (en service-turnos es /finish)
 */
router.post(
  '/:ticketId/done',
  auth(['cajero', 'admin']),
  async (req, res) => {
    const { ticketId } = req.params;

    try {
      const { data } = await axios.post(
        `${SERVICE_TURNOS_URL}/tickets/${ticketId}/finish`
      );

      const ticket = data.ticket || { id: ticketId };
      const io = req.app.get('io');

      await axios
        .put(`${SERVICE_DATOS_URL}/tickets/${ticket.id}/status`, {
          status: 'done',
          finishedAt: ticket.finishedAt || new Date().toISOString(),
          eventType: 'done',
        })
        .catch((err) =>
          console.error(
            'Error update status done en service-datos:',
            err.message
          )
        );

      if (io) {
        io.emit('ticket:done', ticket);
      }

      return res.json({ ok: true, ticket });
    } catch (err) {
      console.error(
        `Error al finalizar ticket ${ticketId}:`,
        err.response?.data || err.message
      );
      return res.status(500).json({ error: 'Error al finalizar ticket' });
    }
  }
);

/**
 * Cancelar ticket
 * - POST /tickets/:ticketId/cancel
 */
router.post(
  '/:ticketId/cancel',
  auth(['cajero', 'admin']),
  async (req, res) => {
    const { ticketId } = req.params;

    try {
      const { data } = await axios.post(
        `${SERVICE_TURNOS_URL}/tickets/${ticketId}/cancel`
      );

      const ticket = data.ticket || { id: ticketId };
      const io = req.app.get('io');

      await axios
        .put(`${SERVICE_DATOS_URL}/tickets/${ticket.id}/status`, {
          status: 'cancelled',
          eventType: 'cancelled',
        })
        .catch((err) =>
          console.error(
            'Error update status cancelled en service-datos:',
            err.message
          )
        );

      if (io) {
        io.emit('ticket:cancelled', ticket);
      }

      return res.json({ ok: true, ticket });
    } catch (err) {
      console.error(
        `Error al cancelar ticket ${ticketId}:`,
        err.response?.data || err.message
      );
      return res.status(500).json({ error: 'Error al cancelar ticket' });
    }
  }
);

/**
 * Obtener tickets pendientes (cola)
 * GET /tickets/pending?branchId=&serviceType=
 * Solo cajero o admin
 *
 * IMPORTANTE: va ANTES de las rutas con :ticketId
 */
router.get('/pending', auth(['cajero', 'admin']), async (req, res) => {
  const branchId = req.query.branchId || req.user.branchId || 'sucursal-1';
  const { serviceType } = req.query;

  try {
    const { data } = await axios.get(
      `${SERVICE_TURNOS_URL}/tickets/pending`,
      {
        params: { branchId, serviceType },
      }
    );

    // Normalizamos la respuesta:
    // - si el micro devuelve { tickets: [...] }
    // - o { pending: [...] }
    // - o directamente un array [...]
    const tickets = Array.isArray(data)
      ? data
      : data.tickets || data.pending || [];

    return res.json({ tickets });
  } catch (err) {
    console.error(
      'Error obteniendo pendientes:',
      err.response?.data || err.message
    );
    return res
      .status(500)
      .json({ error: 'Error obteniendo tickets pendientes' });
  }
});


/**
 * Historial de un ticket
 * - GET /tickets/:ticketId/history
 * - Requiere rol cajero o admin
 */
router.get(
  '/:ticketId/history',
  auth(['cajero', 'admin']),
  async (req, res) => {
    const { ticketId } = req.params;

    try {
      const { data } = await axios.get(
        `${SERVICE_DATOS_URL}/tickets/${ticketId}/history`
      );
      return res.json(data);
    } catch (err) {
      if (err.response && err.response.status === 404) {
        return res
          .status(404)
          .json({ error: 'Sin historial para este ticket' });
      }
      console.error(
        'Error consultando historial:',
        err.response?.data || err.message
      );
      return res
        .status(500)
        .json({ error: 'Error obteniendo historial' });
    }
  }
);

/**
 * Consultar ticket
 * - GET /tickets/:ticketId
 * (DEBE ir al final)
 */
router.get('/:ticketId', async (req, res) => {
  const { ticketId } = req.params;
  try {
    const { data } = await axios.get(
      `${SERVICE_TURNOS_URL}/tickets/${ticketId}`
    );
    return res.json(data);
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({ error: 'Turno no encontrado' });
    }
    console.error(
      'Error consultando turno:',
      err.response?.data || err.message
    );
    return res.status(500).json({ error: 'Error consultando turno' });
  }
});

module.exports = router;

