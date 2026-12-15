import { Router } from 'express';
import { HTTP_STATUS } from '../../constants/httpStatus.js';
import { getDatabaseState, isDatabaseConnected } from '../../config/db.js';
import authRoutes from './auth.routes.js';
import studentRoutes from './student.routes.js';
import organizationRoutes from './organization.routes.js';
import internshipRoutes from './internship.routes.js';
import applicationRoutes from './application.routes.js';
import adminRoutes from './admin.routes.js';
import notificationRoutes from './notification.routes.js';
import reportRoutes from './report.routes.js';
import contactRoutes from './contact.routes.js';

const router = Router();

router.get('/health', (req, res) => {
  const connected = isDatabaseConnected();
  const statusCode = connected ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE;

  res.status(statusCode).json({
    success: connected,
    message: connected
      ? 'SHADENZA API is running'
      : 'SHADENZA API is unavailable: database disconnected',
    data: {
      database: getDatabaseState(),
      environment: process.env.NODE_ENV || 'development',
    },
  });
});

router.use('/auth', authRoutes);
router.use('/students', studentRoutes);
router.use('/student', studentRoutes);
router.use('/organizations', organizationRoutes);
router.use('/organization', organizationRoutes);
router.use('/internships', internshipRoutes);
router.use('/applications', applicationRoutes);
router.use('/admin', adminRoutes);
router.use('/notifications', notificationRoutes);
router.use('/reports', reportRoutes);
router.use('/contact', contactRoutes);

export default router;
