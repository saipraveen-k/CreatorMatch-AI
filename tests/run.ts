import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Runs the tests against a temporary MongoDB, so they never touch the database in your .env file.
 * AI and email keys are cleared as well: no test should call a paid service.
 */
async function main() {
  const database = await MongoMemoryServer.create();
  process.env.MONGODB_URI = database.getUri('gencraft-tests');
  for (const key of ['GROQ_API_KEY', 'GOOGLE_GEMINI_API_KEY', 'RESEND_API_KEY']) process.env[key] = '';
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'test-key';
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'createai-marketplace';

  // Loaded only now, because the app reads MONGODB_URI as soon as it is imported.
  await import('./run-all');
}

main().catch((err) => {
  console.error('Could not start the tests:', err);
  process.exit(1);
});
