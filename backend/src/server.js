import app from './app.js';
import env from './config/env.js';
import { pool } from './db/pool.js';
import { startAlertScheduler, stopAlertScheduler } from './services/alertEvaluator.js';

const server = app.listen(env.PORT, () => {
  console.log(`Server listening on http://localhost:${env.PORT}`);
  startAlertScheduler();
});

process.on('SIGINT', async () => {
  console.log('Shutting down server...');
  stopAlertScheduler();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
});

export default server;
