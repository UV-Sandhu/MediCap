import { Router } from 'express';
import healthRoutes from './health.routes.js';
import authRoutes from './auth.routes.js';
import stationRoutes from './stations.routes.js';
import userRoutes from './users.routes.js';
import catalogRoutes from './catalog.routes.js';
import inventoryRoutes from './inventory.routes.js';
import alertRoutes from './alerts.routes.js';
import dashboardRoutes from './dashboard.routes.js';
import transferRoutes from './transfers.routes.js';
import weatherRoutes from './weather.routes.js';
import temperatureRoutes from './temperature.routes.js';
import plannerRoutes from './planner.routes.js';
import simRoutes from './sim.routes.js';
import truckRoutes from './trucks.routes.js';
import shipmentRoutes from './shipments.routes.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// Public routes
router.use('/', healthRoutes);
router.use('/auth', authRoutes);

// Protected routes (apply requireAuth to routers added after BE4)
router.use(requireAuth);
router.use('/stations', stationRoutes);
router.use('/users', userRoutes);
router.use('/', catalogRoutes);
router.use('/inventory', inventoryRoutes);
router.use('/alerts', alertRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/transfers', transferRoutes);
router.use('/weather', weatherRoutes);
router.use('/temperature', temperatureRoutes);
router.use('/sim', simRoutes);
router.use('/trucks', truckRoutes);
router.use('/shipments', shipmentRoutes);
router.use('/', plannerRoutes);

export default router;
