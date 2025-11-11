const Redis = require('ioredis');

const host = process.env.REDIS_HOST || 'redis';
const port = process.env.REDIS_PORT || 6379;

const redis = new Redis({
  host,
  port
});

redis.on('connect', () => console.log('Redis conectado en service-turnos'));
redis.on('error', (err) => console.error('Error Redis:', err));

module.exports = redis;
