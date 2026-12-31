/**
 * Data kept in memory when MongoDB is offline. It hangs off globalThis because the server can load
 * the same file more than once, and each copy would otherwise see different accounts and sessions.
 */
const holder = globalThis as typeof globalThis & { __gencraftMemory?: Record<string, Map<any, any>> };

export function sharedMap<K, V>(name: string): Map<K, V> {
  const maps = (holder.__gencraftMemory ??= {});
  return (maps[name] ??= new Map<K, V>());
}
