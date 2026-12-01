import app from './app.js';
import { closeDatabasePool } from './config/database.js';
import { env } from './config/env.js';

const server = app.listen(env.port, () => {
  console.log(`Backend server listening on port ${env.port}.`);
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  console.log(`Received ${signal}; shutting down.`);

  server.close(async (error) => {
    if (error) {
      console.error('HTTP server shutdown failed.');
      process.exitCode = 1;
    }

    try {
      await closeDatabasePool();
    } catch {
      console.error('PostgreSQL pool shutdown failed.');
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
