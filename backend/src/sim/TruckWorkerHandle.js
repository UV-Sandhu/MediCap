import { Worker } from 'node:worker_threads';
import { STATE, EVENT } from './TruckAgent.js';

const WORKER_URL = new URL('./truckWorker.js', import.meta.url);

export class TruckWorkerHandle {
  /**
   * @param {{ truck: object, stations: Array, config: object, speed: number, tickMs: number, running?: boolean }} params
   */
  constructor({ truck, stations, config, speed, tickMs, running = false }) {
    this.truck = truck;
    this.truckId = truck.truckId;
    this.plateNumber = truck.plateNumber;
    this.hasRefrigeration = truck.hasRefrigeration ?? false;
    this.homeStation = truck.homeStation;
    this.stations = stations;
    this.config = config;
    this.speed = speed;
    this.tickMs = tickMs;
    this.running = running;

    this.threadId = null;
    this.worker = null;
    this._intentionalExit = false;
    this._tickCallbacks = [];
    this._exitCallbacks = [];

    this._plan = null;
    this._nextStopIndex = null;
    this._restoreState = null;

    this._lastSnapshot = {
      truckId: truck.truckId,
      plateNumber: truck.plateNumber,
      state: truck.status === 'Maintenance' ? STATE.MAINTENANCE : STATE.IDLE,
      latitude: truck.position.latitude,
      longitude: truck.position.longitude,
      shipmentId: null,
      nextStopStationId: null,
      remainingKm: null,
      speedKmh: 0
    };
  }

  get state() {
    return this._lastSnapshot.state;
  }

  get position() {
    return {
      latitude: this._lastSnapshot.latitude,
      longitude: this._lastSnapshot.longitude
    };
  }

  get shipmentId() {
    return this._lastSnapshot.shipmentId ?? null;
  }

  onTick(callback) {
    this._tickCallbacks.push(callback);
  }

  onUnexpectedExit(callback) {
    this._exitCallbacks.push(callback);
  }

  /**
   * Spawns the worker thread (optionally restoring from saved state).
   */
  spawn(restoreOverride = null) {
    this._intentionalExit = false;
    const restore = restoreOverride ?? this._buildRestorePayload();

    const worker = new Worker(WORKER_URL, {
      workerData: {
        truck: {
          ...this.truck,
          position: {
            latitude: this._lastSnapshot.latitude,
            longitude: this._lastSnapshot.longitude
          }
        },
        stations: this.stations,
        config: this.config,
        speed: this.speed,
        tickMs: this.tickMs,
        restore,
        running: this.running
      }
    });

    this.worker = worker;
    this.threadId = worker.threadId;

    console.log(
      `[sim] Truck ${this.truckId} (${this.plateNumber}) running on worker thread ${this.threadId}`
    );

    worker.on('message', (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'TICK') {
        this.threadId = msg.threadId ?? this.threadId;
        if (msg.snapshot) {
          this._lastSnapshot = msg.snapshot;
        }
        this._trackPlanProgress(msg.events ?? []);
        for (const cb of this._tickCallbacks) {
          cb(msg);
        }
      } else if (msg.type === 'ERROR') {
        console.error(`[sim worker ${this.truckId} thread ${msg.threadId}] error:`, msg.message);
      }
    });

    worker.on('error', (err) => {
      console.error(`[sim worker ${this.truckId} thread ${this.threadId}] uncaught error:`, err.message);
    });

    worker.on('exit', (code) => {
      if (this.worker === worker) {
        this.worker = null;
      }
      if (!this._intentionalExit) {
        console.error(
          `[sim] Worker for truck ${this.truckId} exited unexpectedly (code=${code}, thread=${this.threadId}). Scheduling restart...`
        );
        for (const cb of this._exitCallbacks) {
          cb(code);
        }
      }
    });
  }

  _trackPlanProgress(events) {
    for (const ev of events) {
      if (ev.type === EVENT.UNLOADED && this._plan && this._nextStopIndex !== null) {
        this._nextStopIndex++;
      } else if (ev.type === EVENT.SHIPMENT_COMPLETED) {
        this._plan = null;
        this._nextStopIndex = null;
      } else if (ev.type === EVENT.RETURNED_HOME) {
        this._plan = null;
        this._nextStopIndex = null;
      }
    }
  }

  _buildRestorePayload() {
    if (this._restoreState) {
      const payload = this._restoreState;
      this._restoreState = null;
      return payload;
    }

    const st = this._lastSnapshot.state;
    if (st === STATE.IDLE || st === STATE.MAINTENANCE) {
      return null;
    }

    return {
      state: st,
      plan: this._plan,
      position: this.position,
      nextStopIndex: this._nextStopIndex ?? 1
    };
  }

  assign(plan) {
    if (this._lastSnapshot.state !== STATE.IDLE) {
      throw new Error(
        `Truck ${this.truckId} cannot be assigned (current state: ${this._lastSnapshot.state})`
      );
    }
    this._plan = plan;
    this._nextStopIndex = 1;
    this._lastSnapshot = {
      ...this._lastSnapshot,
      state: STATE.LOADING,
      shipmentId: plan.shipmentId
    };
    this.worker?.postMessage({ type: 'ASSIGN', plan });
    return {
      type: EVENT.LOADING_STARTED,
      truckId: this.truckId,
      shipmentId: plan.shipmentId,
      stopId: plan.stops[0]?.stopId ?? null,
      stationId: plan.stops[0]?.stationId ?? null
    };
  }

  restore({ state, plan, position, nextStopIndex }) {
    this._plan = plan ?? null;
    this._nextStopIndex = nextStopIndex ?? 1;
    this._lastSnapshot = {
      ...this._lastSnapshot,
      state,
      latitude: position.latitude,
      longitude: position.longitude,
      shipmentId: plan?.shipmentId ?? null
    };
    this._restoreState = { state, plan, position, nextStopIndex };
  }

  cancel() {
    this._plan = null;
    this._nextStopIndex = null;
    this._restoreState = null;
    if (this._lastSnapshot.state !== STATE.MAINTENANCE) {
      this._lastSnapshot = {
        ...this._lastSnapshot,
        state: STATE.IDLE,
        shipmentId: null,
        nextStopStationId: null,
        remainingKm: null,
        speedKmh: 0
      };
    }
    this.worker?.postMessage({ type: 'CANCEL' });
  }

  setSpeed(speed) {
    this.speed = speed;
    this.worker?.postMessage({ type: 'SPEED', speed });
  }

  setMaintenance(on) {
    if (on) {
      this._lastSnapshot = { ...this._lastSnapshot, state: STATE.MAINTENANCE };
    } else if (this._lastSnapshot.state === STATE.MAINTENANCE) {
      this._lastSnapshot = { ...this._lastSnapshot, state: STATE.IDLE };
    }
    this.worker?.postMessage({ type: 'MAINTENANCE', on });
  }

  setConfig(partial) {
    this.config = { ...this.config, ...partial };
  }

  updatePeers(peers) {
    this.worker?.postMessage({ type: 'PEERS', peers });
  }

  start() {
    this.running = true;
    this.worker?.postMessage({ type: 'START' });
  }

  stop() {
    this.running = false;
    this.worker?.postMessage({ type: 'STOP' });
  }

  snapshot() {
    return { ...this._lastSnapshot };
  }

  async terminate() {
    this._intentionalExit = true;
    this.running = false;
    if (this.worker) {
      const w = this.worker;
      this.worker = null;
      await w.terminate();
    }
  }

  /**
   * Force-terminates the worker WITHOUT setting _intentionalExit (for crash recovery tests).
   */
  async forceKill() {
    if (this.worker) {
      await this.worker.terminate();
    }
  }
}

export default TruckWorkerHandle;
