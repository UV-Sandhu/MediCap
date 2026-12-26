import { parentPort, workerData, threadId } from 'node:worker_threads';
import { TruckAgent, STATE } from './TruckAgent.js';

const { truck, stations = [], config, speed: initialSpeed = 60, tickMs = 1000, restore = null, running = false } = workerData;

const stationMap = new Map(stations.map((s) => [Number(s.stationId ?? s.station_id), s]));
let peers = [];
let speed = initialSpeed;
let intervalId = null;

const world = {
  getStation: (id) => stationMap.get(Number(id)),
  isDockBusy: (stationId, exceptTruckId) =>
    peers.some(
      (p) =>
        p.truckId !== exceptTruckId &&
        p.state === STATE.UNLOADING &&
        Number(p.stationId) === Number(stationId)
    )
};

const agent = new TruckAgent({ truck, world, config });
if (restore) {
  agent.restore(restore);
}

function postTick(events = []) {
  parentPort.postMessage({
    type: 'TICK',
    truckId: agent.truckId,
    events,
    snapshot: agent.snapshot(),
    threadId
  });
}

function startLoop() {
  if (intervalId !== null) return;
  intervalId = setInterval(() => {
    try {
      const dtSim = (tickMs / 1000) * speed;
      const events = agent.tick(dtSim);
      postTick(events);
    } catch (err) {
      parentPort.postMessage({
        type: 'ERROR',
        truckId: agent.truckId,
        message: err.message,
        threadId
      });
    }
  }, tickMs);
}

function stopLoop() {
  if (intervalId !== null) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

parentPort.on('message', (msg) => {
  if (!msg || typeof msg !== 'object') return;

  try {
    switch (msg.type) {
      case 'ASSIGN': {
        const ev = agent.assign(msg.plan);
        postTick([ev]);
        break;
      }

      case 'CANCEL': {
        agent.plan = null;
        agent.shipmentId = null;
        agent.leg = null;
        agent.currentStop = null;
        agent.remaining = 0;
        agent.nextStopIndex = null;
        agent.waitingForDock = false;
        if (agent.state !== STATE.MAINTENANCE) {
          agent.state = STATE.IDLE;
        }
        postTick([]);
        break;
      }

      case 'SPEED':
        speed = msg.speed;
        break;

      case 'PEERS':
        peers = Array.isArray(msg.peers) ? msg.peers : [];
        break;

      case 'MAINTENANCE':
        agent.setMaintenance(Boolean(msg.on));
        postTick([]);
        break;

      case 'START':
        startLoop();
        break;

      case 'STOP':
        stopLoop();
        break;

      case 'TERMINATE':
        stopLoop();
        process.exit(0);
        break;

      default:
        break;
    }
  } catch (err) {
    parentPort.postMessage({
      type: 'ERROR',
      truckId: agent.truckId,
      message: err.message,
      threadId
    });
  }
});

// Announce thread ID and initial snapshot immediately
postTick([]);

if (running) {
  startLoop();
}
