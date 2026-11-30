
import { NextRequest, NextResponse } from "next/server";

import { Connect } from "@/backend/lib/dbConnect";
import { getAuthUser } from "@/backend/lib/auth/getAuthUser";

import { transitionCall } from "@/backend/lib/calling/call-lifecycle";

type CallAction = "accept" | "reject" | "cancel" | "end";

class RouteError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "RouteError";
    this.statusCode = statusCode;
  }
}

export async function handleCallAction(
  request: NextRequest,
  action: CallAction
) {
  await Connect();

  const authUser = await getAuthUser();

  if (!authUser?.userId) {
    throw new RouteError("Authentication required.", 401);
  }

  // URL format: /api/calls/:callId/:action
  const segments = request.nextUrl.pathname
    .split("/")
    .filter(Boolean);

  const callId = segments.at(-2);

  if (!callId) {
    throw new RouteError("Call ID is required.", 400);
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
