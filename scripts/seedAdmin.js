import dotenv from 'dotenv';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { ROLES } from '../src/constants/roles.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS, User } from '../src/models/User.js';
import { logger } from '../src/utils/logger.js';
import { hashPassword } from '../src/utils/password.js';

dotenv.config();

/**
 * Bootstraps the initial Admin account from environment variables.
 * Never hardcodes credentials.
 */
async function seedAdmin() {
  const { MONGODB_URI, ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = process.env;

  if (!MONGODB_URI || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('MONGODB_URI, ADMIN_EMAIL, and ADMIN_PASSWORD must be set in .env');
  }

  const normalizedEmail = String(ADMIN_EMAIL).trim().toLowerCase();
  const fullName = String(ADMIN_NAME || 'Platform Administrator').trim();

  await connectDatabase(MONGODB_URI);

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    if (existing.role !== ROLES.ADMIN) {
      throw new Error('Existing account for ADMIN_EMAIL does not have admin role');
    }
    logger.info('Admin account already exists', { adminEmail: normalizedEmail });
    await disconnectDatabase();
    return;
  }

  const passwordHash = await hashPassword(ADMIN_PASSWORD);
  await User.create({
    fullName,
    email: normalizedEmail,
    passwordHash,
    authProvider: AUTH_PROVIDERS.LOCAL,
    role: ROLES.ADMIN,
    isEmailVerified: true,
    accountStatus: ACCOUNT_STATUSES.ACTIVE,
  });

  logger.info('Admin account seeded successfully', {
    adminEmail: normalizedEmail,
    adminName: fullName,
  });
  await disconnectDatabase();
}

seedAdmin().catch((err) => {
  logger.error('Admin seed failed', { message: err.message });
  process.exit(1);
});
