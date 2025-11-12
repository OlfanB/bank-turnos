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

/* CORS permisivo (temporal para producción inicial).
   Si luego quieres restringirlo, lo afinamos. */
app.use(cors({ origin: true, credentials: false }));
app.use(express.json());
app.use(morgan('dev'));

const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: true, methods: ['GET','POST','PUT','DELETE','OPTIONS'] },
});
app.set('io', io);

io.on('connection', (socket) => {
  console.log('🔌 Cliente WebSocket conectado:', socket.id);
  socket.on('disconnect', () => console.log('❌ Cliente WebSocket desconectado:', socket.id));
});

// Health (sin prefijo)
app.get('/health', (_req, res) => res.json({ ok: true, service: 'api-gateway' }));

// ✅ Montamos todo bajo /api
const api = express.Router();
api.use('/auth', authRoutes);
api.use('/tickets', ticketsRoutes);
api.use('/stats', statsRoutes);
app.use('/api', api);

// 404 JSON (evita HTML que rompe el front)
app.use((req, res) => {
  res.status(404).json({ error: 'Not found', path: req.originalUrl });
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => console.log(`🚀 API Gateway escuchando en puerto ${PORT}`));
