

import { NextRequest, NextResponse } from "next/server";

import { Connect } from "@/backend/lib/dbConnect";
import { getAuthUser } from "@/backend/lib/auth/getAuthUser";
import { withErrorHandler } from "@/backend/lib/errors/withErrorHandler";

import { transitionCall } from "@/backend/lib/calling/call-lifecycle";

import type { CallAction } from "@/backend/lib/calling/call-lifecycle";

class RouteError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "RouteError";
    this.statusCode = statusCode;
  }
}

const ALLOWED_ACTIONS = [
  "accept",
  "reject",
  "cancel",
  "end",
] as const;

function isValidCallAction(value: unknown): value is CallAction {
  return (
    typeof value === "string" &&
    ALLOWED_ACTIONS.includes(value as CallAction)
  );
}

export const POST = withErrorHandler(
  async (
    request: NextRequest,
    context: { params: Promise<{ callId: string }> }
  ) => {
    await Connect();

    const authUser = await getAuthUser();

    if (!authUser?.userId) {
      throw new RouteError("Authentication required.", 401);
    }

    const { callId } = await context.params;

    if (!callId) {
      throw new RouteError("Call ID is required.", 400);
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new RouteError("Invalid request body.", 400);
    }

    const action = (body as Record<string, unknown>).action;

    if (!isValidCallAction(action)) {
      throw new RouteError("Invalid call action.", 400);
    }

    const call = await transitionCall({
      callId,
      actorId: authUser.userId.toString(),
      action,
    });

    return NextResponse.json(
      {
        success: true,
        call,
      },
      { status: 200 }
    );
  }
);
