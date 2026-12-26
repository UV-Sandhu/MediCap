import env from '../config/env.js';
import { TruckAgent, STATE, EVENT } from './TruckAgent.js';
import { TruckWorkerHandle } from './TruckWorkerHandle.js';
import * as transferService from '../services/transferService.js';

/** Map truck agent state to database truck status string */
const STATE_TO_STATUS = {
  [STATE.IDLE]: 'Idle',
  [STATE.LOADING]: 'Loading',
  [STATE.DRIVING]: 'In Transit',
  [STATE.UNLOADING]: 'In Transit',
  [STATE.RETURNING]: 'In Transit',
  [STATE.MAINTENANCE]: 'Maintenance'
};

const VALID_SPEEDS = new Set([1, 10, 60, 300]);

// STUB fallback when Track 1 BE19 (receiveTransfer) is not merged yet
async function defaultReceiveTransfer(actor, transferId, options) {
  if (typeof transferService.receiveTransfer === 'function') {
    return transferService.receiveTransfer(actor, transferId, options);
  }
  throw new Error('Not implemented: receiveTransfer (BE19)');
}

export class SimulationManager {
  /**
   * @param {{ repository?: object, weather?: object, monitor?: object, clock?: object, mode?: string, receiveTransferFn?: Function, invalidateCargoFn?: Function }} deps
   */
  constructor({
    repository = null,
    weather = null,
    monitor = null,
    clock = null,
    mode = null,
    receiveTransferFn = null,
    invalidateCargoFn = null
  } = {}) {
    this.repository = repository;
    this.weather = weather;
    this.monitor = monitor;
    this.clock = clock ?? { now: () => Date.now() };
    this.mode = mode ?? env.SIM_MODE ?? 'agents';
    this._receiveTransfer = receiveTransferFn ?? defaultReceiveTransfer;
    this._invalidateCargo =
      invalidateCargoFn ?? ((shipmentId) => this.monitor?.invalidateCargo?.(shipmentId));

    /** @type {Map<number, TruckAgent | TruckWorkerHandle>} */
    this.agents = new Map();
    this.running = false;
    this.speed = env.SIM_SPEED ?? 60;
    this.tickCount = 0;
    this.liveTemps = new Map();
    this._lastTempLogAt = new Map();

    /** @type {Map<number, object>} Station cache: stationId -> station */
    this._stationCache = new Map();

    this._intervalId = null;
    this._tickRunning = false;
    this._restartTimers = new Map();
    this._workerTickCounter = 0;
  }

  /** Add a TruckAgent to the manager */
  addAgent(agent) {
    this.agents.set(agent.truckId, agent);
  }

  /**
   * Cancels a truck's active assignment and returns the agent to IDLE.
   * @param {number} truckId
   */
  cancelAssignment(truckId) {
    const id = Number(truckId);
    const agent = this.agents.get(id);
    if (!agent) return;

    const oldShipmentId = agent.shipmentId;
    if (oldShipmentId !== null && oldShipmentId !== undefined) {
      this._lastTempLogAt.delete(oldShipmentId);
    }
    this.liveTemps.delete(id);

    if (typeof agent.cancel === 'function') {
      agent.cancel();
      return;
    }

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
  }

  /** Add a station to the manager's world cache */
  addStation(station) {
    const id = station.stationId ?? station.station_id;
    this._stationCache.set(id, station);
  }

  /** The world object passed to agents */
  get world() {
    return {
      getStation: (id) => this._stationCache.get(id),
      isDockBusy: (stationId, exceptTruckId) => {
        for (const [id, agent] of this.agents) {
          if (id === exceptTruckId) continue;
          if (agent.state === STATE.UNLOADING && !agent.waitingForDock) {
            const snap = agent.snapshot();
            if (snap.nextStopStationId === stationId) return true;
          }
        }
        return false;
      }
    };
  }

  /**
   * Rebuilds agents and restores active shipments from the database after restart.
   */
  async loadFromDb() {
    if (!this.repository) {
      throw new Error('SimulationManager.loadFromDb() requires a repository');
    }

    const [stations, trucks, activeShipments] = await Promise.all([
      this.repository.loadStations(),
      this.repository.loadTrucks(),
      this.repository.loadActiveShipments()
    ]);

    this._stationCache.clear();
    for (const st of stations) {
      this.addStation(st);
    }

    this.agents.clear();
    const config = {
      speedKmh: env.TRUCK_SPEED_KMH ?? 60,
      dwellSimSeconds: (env.STOP_DWELL_MIN ?? 15) * 60,
      roadFactor: env.ROAD_FACTOR ?? 1.3
    };

    const truckDbStatus = new Map();
    const stationsList = [...this._stationCache.values()];

    for (const t of trucks) {
      truckDbStatus.set(t.truckId, t.status);
      const truckInit = {
        truckId: t.truckId,
        plateNumber: t.plateNumber,
        hasRefrigeration: t.hasRefrigeration,
        homeStation: t.homeStation,
        position: t.position,
        status: t.status
      };

      const agent =
        this.mode === 'workers'
          ? new TruckWorkerHandle({
              truck: truckInit,
              stations: stationsList,
              config,
              speed: this.speed,
              tickMs: env.SIM_TICK_MS ?? 1000,
              running: this.running
            })
          : new TruckAgent({
              truck: truckInit,
              world: this.world,
              config
            });

      this.addAgent(agent);
    }

    const trucksWithActiveShipment = new Set();

    for (const sh of activeShipments) {
      const agent = this.agents.get(sh.truckId);
      if (!agent) continue;

      trucksWithActiveShipment.add(sh.truckId);

      if (sh.status === 'Loading') {
        if (agent.state === STATE.IDLE) {
          agent.assign(sh);
        }
      } else if (sh.status === 'In Transit') {
        const arrivedIdx = sh.stops.findIndex((s) => s.status === 'Arrived');
        if (arrivedIdx >= 0) {
          agent.restore({
            state: STATE.UNLOADING,
            plan: sh,
            position: agent.position,
            nextStopIndex: arrivedIdx
          });
        } else {
          const pendingIdx = sh.stops.findIndex((s) => s.status === 'Pending');
          if (pendingIdx >= 0) {
            agent.restore({
              state: STATE.DRIVING,
              plan: sh,
              position: agent.position,
              nextStopIndex: pendingIdx
            });
          } else {
            // All stops already completed; return home
            agent.restore({
              state: STATE.RETURNING,
              plan: null,
              position: agent.position
            });
          }
        }
      }
    }

    // Trucks marked In Transit in DB with no active shipment should return home
    for (const [truckId, dbStatus] of truckDbStatus.entries()) {
      if (dbStatus === 'In Transit' && !trucksWithActiveShipment.has(truckId)) {
        const agent = this.agents.get(truckId);
        if (agent && agent.state !== STATE.MAINTENANCE) {
          agent.restore({
            state: STATE.RETURNING,
            plan: null,
            position: agent.position
          });
        }
      }
    }

    if (this.mode === 'workers') {
      for (const handle of this.agents.values()) {
        this._wireAndSpawnWorker(handle);
      }
      this._broadcastPeers();
    }
  }

  _wireAndSpawnWorker(handle) {
    handle.onTick(async (msg) => {
      try {
        await this._handleWorkerTick(handle, msg);
      } catch (err) {
        console.error(`[sim] Worker tick handler error for truck ${handle.truckId}:`, err.message);
      }
    });

    handle.onUnexpectedExit(() => {
      if (this._restartTimers.has(handle.truckId)) return;
      const timer = setTimeout(() => {
        this._restartTimers.delete(handle.truckId);
        if (!this.agents.has(handle.truckId)) return;
        console.log(`[sim] Restarting worker for truck ${handle.truckId} from last snapshot`);
        handle.running = this.running;
        handle.spawn();
        this._broadcastPeers();
      }, 2000);
      this._restartTimers.set(handle.truckId, timer);
    });

    handle.spawn();
  }

  async _handleWorkerTick(handle, msg) {
    if (msg.events && msg.events.length > 0) {
      await this.applyEvents(handle, msg.events);
    }

    // Evaluate weather/temp for this loaded active truck
    if (this.weather && this.monitor) {
      const nowMs = this.clock.now();
      const isLoadedActive =
        handle.shipmentId !== null &&
        handle.shipmentId !== undefined &&
        (handle.state === STATE.LOADING ||
          handle.state === STATE.DRIVING ||
          handle.state === STATE.UNLOADING);

      if (!isLoadedActive) {
        this.liveTemps.delete(handle.truckId);
      } else {
        try {
          const ambient = await this.weather.getTemperature(
            handle.position.latitude,
            handle.position.longitude
          );
          const res = await this.monitor.evaluateShipmentReading({
            shipmentId: handle.shipmentId,
            ambientC: ambient.temperatureC,
            truck: { hasRefrigeration: handle.hasRefrigeration },
            source: ambient.source,
            lastLoggedAtMs: this._lastTempLogAt.get(handle.shipmentId) ?? null,
            nowMs
          });
          if (res.logged) {
            this._lastTempLogAt.set(handle.shipmentId, nowMs);
          }
          if (res.tempStatus === 'N/A') {
            this.liveTemps.delete(handle.truckId);
          } else {
            this.liveTemps.set(handle.truckId, {
              ambientTempC: ambient.temperatureC,
              cargoTempC: res.cargoTempC,
              tempSource: ambient.source,
              tempStatus: res.tempStatus
            });
          }
        } catch (err) {
          console.error(`[sim] Worker temp monitor error for truck ${handle.truckId}:`, err.message);
        }
      }
    }

    // Broadcast shared peer state on each tick
    this._broadcastPeers();

    // Increment logical tickCount roughly once per round of workers
    this._workerTickCounter++;
    const agentCount = Math.max(1, this.agents.size);
    if (this._workerTickCounter % agentCount === 0) {
      this.tickCount++;
      const persistEvery = env.SIM_PERSIST_EVERY ?? 5;
      if (this.tickCount % persistEvery === 0 && this.repository?.savePositions) {
        const positions = [];
        for (const [truckId, agent] of this.agents) {
          if (agent.state !== STATE.IDLE && agent.state !== STATE.MAINTENANCE) {
            positions.push({
              truckId,
              latitude: agent.position.latitude,
              longitude: agent.position.longitude
            });
          }
        }
        if (positions.length > 0) {
          try {
            await this.repository.savePositions(positions);
          } catch (err) {
            console.error('[sim] savePositions error:', err.message);
          }
        }
      }
    }
  }

  _broadcastPeers() {
    if (this.mode !== 'workers') return;
    const peers = [];
    for (const agent of this.agents.values()) {
      const snap = agent.snapshot();
      peers.push({
        truckId: snap.truckId,
        state: snap.state,
        stationId: snap.nextStopStationId
      });
    }
    for (const handle of this.agents.values()) {
      handle.updatePeers?.(peers);
    }
  }

  /**
   * Terminates one truck's worker thread without setting intentional exit (crash recovery test).
   * @param {number} truckId
   */
  async killWorkerForTest(truckId) {
    const handle = this.agents.get(Number(truckId));
    if (!handle || typeof handle.forceKill !== 'function') {
      throw new Error(`No worker handle found for truck ${truckId}`);
    }
    await handle.forceKill();
  }

  /**
   * Cleanly shuts down any worker threads and restart timers.
   */
  async shutdown() {
    this.stop();
    for (const timer of this._restartTimers.values()) {
      clearTimeout(timer);
    }
    this._restartTimers.clear();
    if (this.mode === 'workers') {
      await Promise.all(
        [...this.agents.values()].map((h) => h.terminate?.())
      );
    }
  }

  /**
   * Loads a shipment's plan from the repository and assigns it to its truck agent.
   * Throws a clear error if the truck is missing or not IDLE.
   * @param {number} shipmentId
   */
  async assignShipment(shipmentId) {
    if (!this.repository) {
      throw new Error('SimulationManager.assignShipment() requires a repository');
    }

    const plan = await this.repository.loadPlan(shipmentId);
    if (!plan) {
      throw new Error(`Shipment ${shipmentId} not found`);
    }

    const agent = this.agents.get(plan.truckId);
    if (!agent) {
      throw new Error(`Truck agent ${plan.truckId} not found for shipment ${shipmentId}`);
    }

    if (agent.state !== STATE.IDLE) {
      throw new Error(`Truck ${plan.truckId} is not IDLE (current state: ${agent.state})`);
    }

    return agent.assign(plan);
  }

  /**
   * Start the simulation timer (or worker loops in workers mode).
   */
  start() {
    if (this.running) return;
    this.running = true;
    if (this.mode === 'workers') {
      for (const handle of this.agents.values()) {
        handle.start?.();
      }
      return;
    }
    const tickMs = env.SIM_TICK_MS ?? 1000;
    this._intervalId = setInterval(() => {
      this.tick().catch((err) => console.error('[sim tick error]', err));
    }, tickMs);
  }

  /**
   * Stop the simulation timer (or worker loops in workers mode).
   */
  stop() {
    this.running = false;
    if (this.mode === 'workers') {
      for (const handle of this.agents.values()) {
        handle.stop?.();
      }
    }
    if (this._intervalId !== null) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }

  /**
   * Change simulation speed. Only 1, 10, 60, 300 are accepted.
   * @param {number} n
   */
  setSpeed(n) {
    if (!VALID_SPEEDS.has(n)) {
      throw new Error(`Invalid simulation speed: ${n}. Accepted values are 1, 10, 60, 300.`);
    }
    this.speed = n;
    for (const agent of this.agents.values()) {
      agent.setConfig({ speedKmh: env.TRUCK_SPEED_KMH ?? 60 });
      agent.setSpeed?.(n);
    }
  }

  /**
   * Run one simulation tick. Guard prevents concurrent ticks.
   * Each agent runs in its own try/catch; one failure never stops others.
   */
  async tick() {
    if (this._tickRunning) return;
    this._tickRunning = true;

    try {
      const dtSim = ((env.SIM_TICK_MS ?? 1000) / 1000) * this.speed;

      for (const [truckId, agent] of this.agents) {
        try {
          const events = agent.tick(dtSim);
          await this.applyEvents(agent, events);
        } catch (err) {
          console.error(`[sim] Agent ${truckId} error:`, err.message);
        }
      }

      // S5: read weather and evaluate cargo temperature for active shipments
      if (this.weather && this.monitor) {
        const nowMs = this.clock.now();
        for (const [truckId, agent] of this.agents) {
          const isLoadedActive =
            agent.shipmentId !== null &&
            agent.shipmentId !== undefined &&
            (agent.state === STATE.LOADING ||
              agent.state === STATE.DRIVING ||
              agent.state === STATE.UNLOADING);

          if (!isLoadedActive) {
            this.liveTemps.delete(truckId);
            continue;
          }

          try {
            const ambient = await this.weather.getTemperature(
              agent.position.latitude,
              agent.position.longitude
            );
            const res = await this.monitor.evaluateShipmentReading({
              shipmentId: agent.shipmentId,
              ambientC: ambient.temperatureC,
              truck: { hasRefrigeration: agent.hasRefrigeration },
              source: ambient.source,
              lastLoggedAtMs: this._lastTempLogAt.get(agent.shipmentId) ?? null,
              nowMs
            });

            if (res.logged) {
              this._lastTempLogAt.set(agent.shipmentId, nowMs);
            }

            if (res.tempStatus === 'N/A') {
              this.liveTemps.delete(truckId);
            } else {
              this.liveTemps.set(truckId, {
                ambientTempC: ambient.temperatureC,
                cargoTempC: res.cargoTempC,
                tempSource: ambient.source,
                tempStatus: res.tempStatus
              });
            }
          } catch (err) {
            console.error(`[sim] Temp monitor error for truck ${truckId}:`, err.message);
          }
        }
      }

      this.tickCount++;

      // Persist positions periodically
      const persistEvery = env.SIM_PERSIST_EVERY ?? 5;
      if (this.tickCount % persistEvery === 0 && this.repository?.savePositions) {
        const positions = [];
        for (const [truckId, agent] of this.agents) {
          if (agent.state !== STATE.IDLE && agent.state !== STATE.MAINTENANCE) {
            positions.push({
              truckId,
              latitude: agent.position.latitude,
              longitude: agent.position.longitude
            });
          }
        }
        if (positions.length > 0) {
          try {
            await this.repository.savePositions(positions);
          } catch (err) {
            console.error('[sim] savePositions error:', err.message);
          }
        }
      }
    } finally {
      this._tickRunning = false;
    }
  }

  /**
   * Maps agent events to idempotent database updates.
   * Database errors are caught and logged per truck; the agent keeps its state.
   * @param {TruckAgent} agent
   * @param {Array<object>} events
   */
  async applyEvents(agent, events) {
    if (!events || events.length === 0 || !this.repository) return;

    const now = new Date(this.clock.now());

    for (const event of events) {
      try {
        switch (event.type) {
          case EVENT.LOADING_STARTED:
            // Launch already set shipment and truck status to Loading
            break;

          case EVENT.DEPARTED:
            await this.repository.markDeparted(event.shipmentId, event.stopId, now);
            this._invalidateCargo(event.shipmentId);
            break;

          case EVENT.ARRIVED:
            await this.repository.markArrived(event.stopId, now);
            break;

          case EVENT.UNLOADED: {
            await this.repository.markUnloaded(event.stopId, now);
            if (env.AUTO_CONFIRM_RECEIPT && this.repository.getInTransitTransfersForStop) {
              const transferIds = await this.repository.getInTransitTransfersForStop(
                event.shipmentId,
                event.stationId
              );
              if (transferIds.length > 0) {
                const actor = await this.repository.getSystemActor(event.stationId);
                for (const transferId of transferIds) {
                  await this._receiveTransfer(actor, transferId, { skipArrivalCheck: true });
                }
              }
            }
            this._invalidateCargo(event.shipmentId);
            break;
          }

          case EVENT.SHIPMENT_COMPLETED:
            await this.repository.markShipmentCompleted(event.shipmentId, now);
            this._lastTempLogAt.delete(event.shipmentId);
            this.liveTemps.delete(agent.truckId);
            if (agent.state === STATE.IDLE) {
              await this.repository.setTruck(agent.truckId, {
                status: 'Idle',
                latitude: agent.homeStation.latitude,
                longitude: agent.homeStation.longitude
              });
            } else {
              await this.repository.setTruck(agent.truckId, { status: 'In Transit' });
            }
            break;

          case EVENT.RETURNED_HOME:
            await this.repository.setTruck(agent.truckId, {
              status: 'Idle',
              latitude: agent.homeStation.latitude,
              longitude: agent.homeStation.longitude
            });
            this.liveTemps.delete(agent.truckId);
            break;

          default:
            break;
        }
      } catch (err) {
        console.error(`[sim] applyEvents(${event.type}) error for truck ${agent.truckId}:`, err.message);
      }
    }
  }

  /**
   * Returns the Contract GET /sim/state snapshot.
   */
  snapshot() {
    const trucks = [];

    for (const [truckId, agent] of this.agents) {
      const snap = agent.snapshot();
      const liveTemp = this.liveTemps.get(truckId) ?? null;
      const moving = snap.state === STATE.DRIVING || snap.state === STATE.RETURNING;
      let etaSeconds = null;
      if (moving && snap.remainingKm != null && snap.speedKmh > 0) {
        etaSeconds = Math.round((snap.remainingKm / snap.speedKmh) * 3600 / this.speed);
      }

      const nextStopStation =
        snap.nextStopStationId !== null ? this._stationCache.get(snap.nextStopStationId) : null;

      trucks.push({
        truckId: snap.truckId,
        plateNumber: snap.plateNumber,
        status: STATE_TO_STATUS[snap.state] ?? snap.state,
        state: snap.state,
        latitude: snap.latitude,
        longitude: snap.longitude,
        shipmentId: snap.shipmentId,
        nextStopStationId: snap.nextStopStationId,
        nextStopStationName: nextStopStation?.stationName ?? null,
        remainingKm: snap.remainingKm,
        etaSeconds,
        speedKmh: snap.speedKmh,
        ambientTempC: liveTemp?.ambientTempC ?? null,
        cargoTempC: liveTemp?.cargoTempC ?? null,
        tempSource: liveTemp?.tempSource ?? null,
        tempStatus: liveTemp?.tempStatus ?? 'N/A',
        updatedAt: new Date(this.clock.now()).toISOString()
      });
    }

    return {
      running: this.running,
      speed: this.speed,
      tickCount: this.tickCount,
      serverTime: new Date(this.clock.now()).toISOString(),
      trucks
    };
  }
}
