
import { startCallTimeoutWorker } from "@/backend/lib/calling/call-timeout-worker";

startCallTimeoutWorker().catch((error) => {
  console.error("Unable to start call timeout worker:", error);
  process.exit(1);
});
