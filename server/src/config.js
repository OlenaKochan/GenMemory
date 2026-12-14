import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Copy server/.env.example to server/.env.`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  databaseUrl: required('DATABASE_URL'),
  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  uploadsDir: path.resolve(here, '..', 'uploads'),
  schemaFile: path.resolve(here, '..', '..', 'database', 'schema.sql'),
  // Built frontend (npm run build). In production Express serves it, so site and API share one HTTPS origin.
  clientDist: path.resolve(here, '..', '..', 'client', 'dist'),
  // Local Python AI service (FastAPI: restore, colorize, animate) in /ai-service
  restorationServiceUrl: process.env.RESTORATION_SERVICE_URL || 'http://127.0.0.1:5000',
};
