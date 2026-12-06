import Redis from "ioredis";
import type { CaptureRecord } from "./constants";

export const isKvConfigured = !!process.env.REDIS_URL;

// Lazy-initialize client to prevent compile-time connection hangs and warnings
let redisInstance: Redis | null = null;

function getRedis(): Redis | null {
  if (!redisInstance && process.env.REDIS_URL) {
    try {
      const rawUrl = process.env.REDIS_URL.trim();
      redisInstance = new Redis(rawUrl, {
        maxRetriesPerRequest: 1,
        connectTimeout: 5000,
        lazyConnect: true,
      });
    } catch (e) {
      console.error("Failed to initialize Redis client:", e);
    }
  }
  return redisInstance;
}

async function getConnectedRedis(): Promise<Redis | null> {
  const client = getRedis();
  if (!client) return null;
  if (client.status === "wait") {
    await client.connect();
  }
  return client;
}

// Generic key-value wrapper retained for simple lookups
export const kv = {
  get: async <T = any>(key: string): Promise<T | null> => {
    const client = await getConnectedRedis();
    if (!client) return null;
    const value = await client.get(key);
    if (!value) return null;
    try {
      return JSON.parse(value) as T;
    } catch {
      return value as unknown as T;
    }
  },

  set: async (key: string, value: any): Promise<string> => {
    const client = await getConnectedRedis();
    if (!client) throw new Error("Redis client not initialized");
    const stringValue = typeof value === "string" ? value : JSON.stringify(value);
    const result = await client.set(key, stringValue);
    return result || "OK";
  },
};

// Atomic Record Store Keys (Hash + Sorted Set per Google Doc ID)
const itemsKey = (docId: string) => `factbook:items:${docId.trim()}`;
const indexKey = (docId: string) => `factbook:index:${docId.trim()}`;
const migratedKey = (docId: string) => `factbook:migrated:v2:${docId.trim()}`;
const legacyKey = (docId: string) => `factbook:records:${docId.trim()}`;

export function extractSortScore(record: CaptureRecord, fallbackIndex = 0): number {
  if (typeof record.createdAt === "number" && Number.isFinite(record.createdAt)) {
    return record.createdAt;
  }
  const numericId = Number(record.id);
  if (Number.isFinite(numericId) && numericId > 1_000_000_000_000) {
    return numericId;
  }
  const parsedTs = Date.parse(record.timestamp);
  if (Number.isFinite(parsedTs)) {
    return parsedTs;
  }
  return Date.now() - fallbackIndex;
}

/**
 * Non-destructively migrates legacy JSON array records (`factbook:records:<docId>`)
 * into atomic Hash + Sorted Set keys once per Doc ID.
 */
async function ensureMigrated(client: Redis, docId: string): Promise<void> {
  const alreadyMigrated = await client.get(migratedKey(docId));
  if (alreadyMigrated === "1") return;

  const rawLegacy = await client.get(legacyKey(docId));
  if (rawLegacy) {
    try {
      const legacyRecords = JSON.parse(rawLegacy);
      if (Array.isArray(legacyRecords) && legacyRecords.length > 0) {
        const pipe = client.pipeline();
        const iKey = itemsKey(docId);
        const zKey = indexKey(docId);
        legacyRecords.forEach((rec: CaptureRecord, idx: number) => {
          if (!rec || !rec.id) return;
          const id = String(rec.id);
          const score = extractSortScore(rec, idx);
          const normalized: CaptureRecord = { ...rec, id, createdAt: score };
          pipe.hsetnx(iKey, id, JSON.stringify(normalized));
          pipe.zadd(zKey, "NX", score, id);
        });
        pipe.set(migratedKey(docId), "1");
        await pipe.exec();
        return;
      }
    } catch (e) {
      console.warn("Legacy Redis array migration parse skipped:", e);
    }
  }

  await client.set(migratedKey(docId), "1");
}

export async function listRecords(docId: string): Promise<CaptureRecord[]> {
  const client = await getConnectedRedis();
  if (!client || !docId.trim()) return [];

  await ensureMigrated(client, docId);

  const ids = await client.zrevrange(indexKey(docId), 0, -1);
  if (!ids || ids.length === 0) return [];

  const rawItems = await client.hmget(itemsKey(docId), ...ids);
  const records: CaptureRecord[] = [];
  for (const raw of rawItems) {
    if (!raw) continue;
    try {
      records.push(JSON.parse(raw) as CaptureRecord);
    } catch {
      // Skip corrupted entries safely
    }
  }
  return records;
}

export async function getRecord(docId: string, id: string): Promise<CaptureRecord | null> {
  const client = await getConnectedRedis();
  if (!client || !docId.trim() || !id.trim()) return null;

  await ensureMigrated(client, docId);

  const raw = await client.hget(itemsKey(docId), id.trim());
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CaptureRecord;
  } catch {
    return null;
  }
}

export async function upsertRecord(docId: string, record: CaptureRecord): Promise<CaptureRecord> {
  const client = await getConnectedRedis();
  if (!client) throw new Error("Redis client not initialized");

  await ensureMigrated(client, docId);

  const score = extractSortScore(record);
  const normalized: CaptureRecord = {
    ...record,
    id: String(record.id),
    createdAt: score,
  };

  const pipe = client.pipeline();
  pipe.hset(itemsKey(docId), normalized.id, JSON.stringify(normalized));
  pipe.zadd(indexKey(docId), score, normalized.id);
  await pipe.exec();

  return normalized;
}

export async function updateRecord(
  docId: string,
  id: string,
  patch: Partial<Pick<CaptureRecord, "formattedText" | "categories" | "sourceTitle" | "sourceUrl" | "context" | "syncResults">>
): Promise<CaptureRecord | null> {
  const existing = await getRecord(docId, id);
  if (!existing) return null;

  const updated: CaptureRecord = {
    ...existing,
    ...patch,
    id: existing.id,
    createdAt: existing.createdAt ?? extractSortScore(existing),
  };

  return upsertRecord(docId, updated);
}

export async function deleteRecord(docId: string, id: string): Promise<boolean> {
  const client = await getConnectedRedis();
  if (!client || !docId.trim() || !id.trim()) return false;

  await ensureMigrated(client, docId);

  const pipe = client.pipeline();
  pipe.hdel(itemsKey(docId), id.trim());
  pipe.zrem(indexKey(docId), id.trim());
  const results = await pipe.exec();

  const hdelCount = Number(results?.[0]?.[1] ?? 0);
  return hdelCount > 0;
}
