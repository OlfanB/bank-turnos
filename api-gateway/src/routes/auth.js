// api-gateway/src/routes/auth.js
const express = require('express');
const axios = require('axios');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const router = express.Router();

const SERVICE_DATOS_URL = process.env.SERVICE_DATOS_URL || 'http://service-datos:4002';
const JWT_SECRET = process.env.JWT_SECRET || 'supersecreto';

// Crear usuario (cajero/admin) - uso interno
router.post('/register', async (req, res) => {
  const { username, password, role = 'cajero', branchId } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'username y password requeridos' });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    await axios.post(`${SERVICE_DATOS_URL}/users`, {
      username,
      passwordHash,
      role,
      branchId,
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('Error register:', err.message);
    res.status(500).json({ error: 'Error registrando usuario' });
  }
});

// Login
router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Datos incompletos' });
  }

  try {
    const { data } = await axios.post(`${SERVICE_DATOS_URL}/users/validate`, { username });
    const user = data.user;

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        role: user.role,
        branchId: user.branch_id,
      },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.json({ token, role: user.role, branchId: user.branch_id });
  } catch (err) {
    console.error('Error login:', err.message);
    if (err.response && err.response.status === 404) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }
    res.status(500).json({ error: 'Error en login' });
  }
});

module.exports = router;