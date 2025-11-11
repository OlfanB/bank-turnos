// api-gateway/src/middlewares/auth.js
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'supersecreto';

function auth(roles = []) {
  // Permitir pasar un solo rol como string
  if (typeof roles === 'string') {
    roles = [roles];
  }

  return (req, res, next) => {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Token requerido o inválido' });
    }

    const token = header.slice(7);

    try {
      const payload = jwt.verify(token, JWT_SECRET);
      req.user = payload;

      // Si no hay roles requeridos, solo validamos token
      if (!roles.length) {
        return next();
      }

      // Admin siempre puede
      if (payload.role === 'admin') {
        return next();
      }

      // Si su rol está en la lista, pasa
      if (roles.includes(payload.role)) {
        return next();
      }

      return res.status(403).json({ error: 'Permisos insuficientes' });
    } catch (err) {
      console.error('Error verificando token:', err.message);
      return res.status(401).json({ error: 'Token inválido o expirado' });
    }
  };
}

module.exports = auth;
