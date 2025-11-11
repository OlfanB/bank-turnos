-- Script de inicialización opcional para Postgres

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL,
  branch_id VARCHAR(50),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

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

CREATE TABLE IF NOT EXISTS ticket_events (
  id SERIAL PRIMARY KEY,
  ticket_id VARCHAR(100) NOT NULL,
  event_type VARCHAR(30) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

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

INSERT INTO users (username, password_hash, role, branch_id)
VALUES
  ('cliente1', '12345', 'cliente', 'sucursal-1'),
  ('cajero1',  '12345', 'cajero',  'sucursal-1'),
  ('admin1',   '12345', 'admin',   'sucursal-1')
ON CONFLICT (username) DO NOTHING;
