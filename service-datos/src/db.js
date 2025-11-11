require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.POSTGRES_HOST || 'postgres',
  port: process.env.POSTGRES_PORT || 5432,
  user: process.env.POSTGRES_USER || 'postgres',
  password: process.env.POSTGRES_PASSWORD || 'postgres',
  database: process.env.POSTGRES_DB || 'turnos_db'
});

pool.on('connect', () => console.log('PostgreSQL conectado en service-datos'));
pool.on('error', (err) => console.error('Error PostgreSQL:', err));

module.exports = pool;
