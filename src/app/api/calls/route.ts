
import { NextRequest, NextResponse } from "next/server";

import { Connect } from "@/backend/lib/dbConnect";
import { getAuthUser } from "@/backend/lib/auth/getAuthUser";
import { withErrorHandler } from "@/backend/lib/errors/withErrorHandler";

import { createCall } from "@/backend/lib/calling/call-service";
import { validateCreateCallInput } from "@/backend/lib/validations/call-validation";

class RouteError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const POST = withErrorHandler(
  async (request: NextRequest) => {
    await Connect();

    const authUser = await getAuthUser();

    if (!authUser?.userId) {
      throw new RouteError("Authentication required.", 401);
    }

    const body = await request.json().catch(() => null);

    const validation = validateCreateCallInput(body);

    if (!validation.valid) {
      throw new RouteError(validation.message, 400);
    }

    const call = await createCall({
      callerId: authUser.userId.toString(),
      conversationId: validation.data.conversationId,
      callType: validation.data.callType,
      idempotencyKey: validation.data.idempotencyKey,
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
