


import Call from "@/backend/models/call";
import { Connect } from "@/backend/lib/dbConnect";
import { markCallMissed } from "@/backend/lib/calling/call-lifecycle";

const RING_TIMEOUT_MS = 45_000;
const POLL_INTERVAL_MS = 5_000;
const BATCH_SIZE = 100;

let isRunning = false;

export async function processExpiredCalls(): Promise<number> {
  await Connect();

  const cutoff = new Date(Date.now() - RING_TIMEOUT_MS);

  const expiredCalls = await Call.find({
    status: "ringing",
    startedAt: { $lte: cutoff },
  })
    .select("_id")
    .sort({ startedAt: 1 })
    .limit(BATCH_SIZE)
    .lean();

  let processed = 0;

  for (const call of expiredCalls) {
    try {
      const changed = await markCallMissed(
        call._id.toString()
      );

      if (changed) {
        processed += 1;
      }
    } catch (error) {
      // A concurrent accept/cancel/reject may have won.
      // Keep processing the remaining calls.
      console.error(
        `Failed to process call timeout ${call._id}:`,
        error
      );
    }
  }

  return processed;
}

export async function startCallTimeoutWorker(): Promise<void> {
  if (isRunning) {
    return;
  }

  isRunning = true;

  while (isRunning) {
    try {
      await processExpiredCalls();
    } catch (error) {
      console.error("Call timeout worker error:", error);
    }

    await new Promise((resolve) =>
      setTimeout(resolve, POLL_INTERVAL_MS)
    );
  }
}

export function stopCallTimeoutWorker(): void {
  isRunning = false;
}
