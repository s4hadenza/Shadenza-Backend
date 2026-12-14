import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

const READY_STATES = Object.freeze({
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
});

let listenersRegistered = false;

function registerConnectionListeners() {
  if (listenersRegistered) {
    return;
  }
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connection established');
  });

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB connection error', { message: err.message });
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB connection disconnected');
  });
}

/**
 * Connects to MongoDB Atlas using Mongoose.
 */
export async function connectDB(mongoUri = process.env.MONGODB_URI) {
  if (!mongoUri || typeof mongoUri !== 'string') {
    throw new Error('MONGODB_URI is required to connect to MongoDB');
  }

  registerConnectionListeners();

  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
    });
    return mongoose.connection;
  } catch (err) {
    logger.error('Failed to connect to MongoDB', { message: err.message });
    throw err;
  }
}

export const connectDatabase = connectDB;

export async function disconnectDatabase() {
  await mongoose.disconnect();
  logger.info('Disconnected from MongoDB');
}

export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

export function getDatabaseState() {
  return READY_STATES[mongoose.connection.readyState] ?? 'disconnected';
}
