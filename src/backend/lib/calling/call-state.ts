// This file defines which state transitions are legal. 
// A call that has reached a terminal state cannot be accepted or ended again.
import type { CallStatus } from "@/types/calling";

const TERMINAL_CALL_STATUSES = new Set<CallStatus>([
  "rejected",
  "missed",
  "ended",
  "failed",
  "cancelled"
]);

const ALLOWED_TRANSITIONS: Record<CallStatus, readonly CallStatus[]> = {
  ringing: ["accepted", "rejected", "missed", "failed","cancelled"],
  accepted: ["ended", "failed"],
  rejected: [],
  missed: [],
  cancelled:[],
  ended: [],
  failed: [],
};

export function canTransitionCall(
  currentStatus: CallStatus,
  nextStatus: CallStatus
): boolean {
  return ALLOWED_TRANSITIONS[currentStatus].includes(nextStatus);
}

export function isTerminalCallStatus(status: CallStatus): boolean {
  return TERMINAL_CALL_STATUSES.has(status);
}

export function getAllowedCallTransitions(
  status: CallStatus
): readonly CallStatus[] {
  return ALLOWED_TRANSITIONS[status];
}
