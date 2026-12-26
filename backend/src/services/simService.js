import env from '../config/env.js';
import { getSimulation } from '../sim/registry.js';

function emptySnapshot() {
  return {
    running: false,
    speed: env.SIM_SPEED ?? 60,
    tickCount: 0,
    serverTime: new Date().toISOString(),
    trucks: []
  };
}

export function getSimState() {
  const manager = getSimulation();
  return manager ? manager.snapshot() : emptySnapshot();
}

export function startSim() {
  const manager = getSimulation();
  if (!manager) return emptySnapshot();
  manager.start();
  return manager.snapshot();
}

export function stopSim() {
  const manager = getSimulation();
  if (!manager) return emptySnapshot();
  manager.stop();
  return manager.snapshot();
}

export function setSimSpeed(speed) {
  const manager = getSimulation();
  if (!manager) return emptySnapshot();
  manager.setSpeed(speed);
  return manager.snapshot();
}

export default {
  getSimState,
  startSim,
  stopSim,
  setSimSpeed
};
