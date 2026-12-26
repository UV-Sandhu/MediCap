import app from './app.js';
import env from './config/env.js';
import { pool } from './db/pool.js';
import { startAlertScheduler, stopAlertScheduler } from './services/alertEvaluator.js';
import { SimulationManager } from './sim/SimulationManager.js';
import * as simRepository from './sim/simRepository.js';
import { setSimulation, getSimulation } from './sim/registry.js';
import * as weatherService from './weather/weatherService.js';
import * as temperatureMonitor from './weather/temperatureMonitor.js';

const server = app.listen(env.PORT, async () => {
  console.log(`Server listening on http://localhost:${env.PORT}`);
  startAlertScheduler();

  try {
    const manager = new SimulationManager({
      repository: simRepository,
      weather: weatherService,
      monitor: temperatureMonitor
    });
    await manager.loadFromDb();
    setSimulation(manager);
    if (env.SIM_AUTOSTART) {
      manager.start();
    }
    console.log(
      `Simulation initialized (${manager.agents.size} trucks, running=${manager.running})`
    );
  } catch (err) {
    console.error('[sim] Failed to initialize simulation:', err.message);
  }
});

process.on('SIGINT', async () => {
  console.log('Shutting down server...');
  stopAlertScheduler();
  await getSimulation()?.shutdown?.();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
});

export default server;
