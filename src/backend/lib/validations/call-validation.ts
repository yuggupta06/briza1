
import type { CallType, CreateCallInput } from "@/types/calling";

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9_-]{16,128}$/;

export function isValidObjectIdString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    OBJECT_ID_REGEX.test(value)
  );
}

export function isValidCallType(value: unknown): value is CallType {
  return value === "audio" || value === "video";
}

export function validateCreateCallInput(
  value: unknown
):
  | { valid: true; data: CreateCallInput }
  | { valid: false; message: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      valid: false,
      message: "Invalid request body",
    };
  }

  const body = value as Record<string, unknown>;

  if (!isValidObjectIdString(body.conversationId)) {
    return {
      valid: false,
      message: "Invalid conversation ID",
    };
  }

  if (!isValidCallType(body.callType)) {
    return {
      valid: false,
      message: "Call type must be audio or video",
    };
  }

  if (
    typeof body.idempotencyKey !== "string" ||
    !IDEMPOTENCY_KEY_REGEX.test(body.idempotencyKey)
  ) {
    return {
      valid: false,
      message: "Invalid idempotency key",
    };
  }

  return {
    valid: true,
    data: {
      conversationId: body.conversationId,
      callType: body.callType,
      idempotencyKey: body.idempotencyKey,
    },
  };
}
