import { db } from "../db";
import {
  softDeleteCardioWorkoutLogsBySourceKey,
  uploadCardioWorkoutLogsAppendOnly,
} from "../sync/cardioWorkoutCloudSync";

const LOG_DELETE = "log-delete";
const LOG_UPSERT = "log-upsert";

function outboxId(userId, logId) {
  return `${userId}:${String(logId)}`;
}

export async function queueCardioCompanionLog(userId, log) {
  if (!userId || log?.id === null || log?.id === undefined) {
    throw new Error("A signed-in user and completed cardio workout are required.");
  }

  const updatedAt = new Date().toISOString();
  const item = {
    id: `${outboxId(userId, log.id)}:${LOG_UPSERT}`,
    log,
    logId: String(log.id),
    operation: LOG_UPSERT,
    updatedAt,
    userId,
  };

  await db.cardioCompanionOutbox.put(item);
  return item;
}

export async function queueCardioCompanionLogDeletion(userId, logId) {
  if (!userId || logId === null || logId === undefined) {
    throw new Error("A signed-in user and completed cardio workout are required.");
  }

  const item = {
    id: `${outboxId(userId, logId)}:${LOG_DELETE}`,
    logId: String(logId),
    operation: LOG_DELETE,
    updatedAt: new Date().toISOString(),
    userId,
  };

  await db.cardioCompanionOutbox.put(item);
  return item;
}

export async function getCardioCompanionOutbox(userId) {
  if (!userId) return [];

  return db.cardioCompanionOutbox.where("userId").equals(userId).sortBy("updatedAt");
}

export async function getCardioCompanionOutboxCount(userId) {
  if (!userId) return 0;

  return db.cardioCompanionOutbox.where("userId").equals(userId).count();
}

async function acknowledgeCardioCompanionOutboxItem(item) {
  await db.transaction("rw", db.cardioCompanionOutbox, async () => {
    const current = await db.cardioCompanionOutbox.get(item.id);

    if (current?.updatedAt === item.updatedAt) {
      await db.cardioCompanionOutbox.delete(item.id);
    }
  });
}

export async function flushCardioCompanionOutbox(userId, session) {
  const queued = await getCardioCompanionOutbox(userId);
  const failed = [];

  for (const item of queued) {
    try {
      if (item.operation === LOG_DELETE) {
        await softDeleteCardioWorkoutLogsBySourceKey(item.logId, session);
      } else {
        await uploadCardioWorkoutLogsAppendOnly([item.log], session);
      }
      await acknowledgeCardioCompanionOutboxItem(item);
    } catch (error) {
      console.error("Cardio Companion log upload failed:", error);
      failed.push({ id: item.logId, message: error.message });
    }
  }

  return {
    failed,
    remaining: await getCardioCompanionOutbox(userId),
    uploaded: queued.length - failed.length,
  };
}
