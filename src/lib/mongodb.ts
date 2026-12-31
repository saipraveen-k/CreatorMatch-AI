import mongoose from 'mongoose';

// Set MONGODB_URI to an empty value to run without a database; everything then stays in memory.
const MONGODB_URI = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/gencraft-marketplace';

// After a failed attempt, wait before trying again so requests are not held up one by one.
const RETRY_AFTER_MS = 30_000;
let lastFailureAt = 0;

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose | null> | null;
}

declare global {
  var mongooseCache: MongooseCache | undefined;
}

let cached: MongooseCache = global.mongooseCache || { conn: null, promise: null };

if (!global.mongooseCache) {
  global.mongooseCache = cached;
}

export async function connectToDatabase(): Promise<typeof mongoose | null> {
  if (cached.conn) {
    return cached.conn;
  }

  if (!MONGODB_URI || Date.now() - lastFailureAt < RETRY_AFTER_MS) {
    return null;
  }

  if (!cached.promise) {
    const opts = {
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
    };

    cached.promise = mongoose.connect(MONGODB_URI, opts).then((m) => {
      console.log('Successfully connected to MongoDB.');
      return m;
    }).catch((err) => {
      console.warn('MongoDB connection warning:', err.message || err);
      cached.promise = null;
      lastFailureAt = Date.now();
      return null;
    });
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    console.warn('Failed to resolve MongoDB connection:', e);
    return null;
  }

  return cached.conn;
}
