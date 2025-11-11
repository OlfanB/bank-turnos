const express = require('express');
const axios = require('axios');
const auth = require('../middlewares/auth');

const router = express.Router();

const SERVICE_DATOS_URL = process.env.SERVICE_DATOS_URL || 'http://service-datos:4002';

// 📊 Obtener estadísticas del día
router.get('/', auth('admin'), async (req, res) => {
  try {
    const { data } = await axios.get(`${SERVICE_DATOS_URL}/stats/raw`);
    const tickets = data.tickets || [];

    const byBranch = {};

    for (const t of tickets) {
      if (!byBranch[t.branch_id]) {
        byBranch[t.branch_id] = { total: 0, espera: 0, atencion: 0, completados: 0 };
      }

      byBranch[t.branch_id].total++;
      if (t.called_at && t.created_at)
        byBranch[t.branch_id].espera +=
          new Date(t.called_at) - new Date(t.created_at);
      if (t.finished_at && t.served_at)
        byBranch[t.branch_id].atencion +=
          new Date(t.finished_at) - new Date(t.served_at);
      if (t.status === 'done') byBranch[t.branch_id].completados++;
    }

    const resumen = Object.entries(byBranch).map(([branch, d]) => ({
      branch,
      total: d.total,
      completados: d.completados,
      promedio_espera:
        d.completados > 0 ? Math.round(d.espera / d.completados / 1000) : 0,
      promedio_atencion:
        d.completados > 0 ? Math.round(d.atencion / d.completados / 1000) : 0,
    }));

    res.json({ resumen });
  } catch (err) {
    console.error('Error obteniendo stats', err.message);
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
