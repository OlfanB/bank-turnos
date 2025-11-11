// api-gateway/src/index.js

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const http = require('http');
const { Server } = require('socket.io');

const authRoutes = require('./routes/auth');
const ticketsRoutes = require('./routes/tickets');
const statsRoutes = require('./routes/stats');

const app = express();

// ===============================================
// 🌐 Configuración CORS segura y flexible
// ===============================================
const allowedOrigins = [
  'http://localhost:5173',   // desarrollo local
  'http://localhost',        // si accedes directo sin puerto
  'http://127.0.0.1:5173',   // compatibilidad con localhost IPv4
  'http://192.168.1.10:5173', // ejemplo: tu IP LAN (puedes cambiarla)
  'http://TU_IP_PUBLICA',    // <-- reemplaza por tu IP pública
  'https://tu-dominio.com',  // <-- reemplaza por tu dominio (si lo tienes)
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // permite Postman, curl, etc.
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      console.warn('🚫 Origen no permitido por CORS:', origin);
      return callback(new Error('No autorizado por CORS'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: false,
  })
);

app.use(express.json());
app.use(morgan('dev'));

// ===============================================
// 🧠 Creación del servidor HTTP y configuración WebSocket
// ===============================================
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  },
});

// Exponer instancia io para las rutas
app.set('io', io);

// ===============================================
// 🔌 Eventos de conexión WebSocket
// ===============================================
io.on('connection', (socket) => {
  console.log('🔌 Cliente WebSocket conectado:', socket.id);
  socket.on('disconnect', () => {
    console.log('❌ Cliente WebSocket desconectado:', socket.id);
  });
});

// ===============================================
// 🧩 Healthcheck
// ===============================================
app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'api-gateway' });
});

// ===============================================
// 🚏 Rutas principales
// ===============================================
app.use('/auth', authRoutes);
app.use('/tickets', ticketsRoutes);
app.use('/stats', statsRoutes);

// ===============================================
// 🚀 Inicio del servidor
// ===============================================
const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`🚀 API Gateway escuchando en puerto ${PORT}`);
});
