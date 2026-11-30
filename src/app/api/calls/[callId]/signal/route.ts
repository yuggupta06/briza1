
import { NextRequest, NextResponse } from "next/server";

import { Connect } from "@/backend/lib/dbConnect";
import { getAuthUser } from "@/backend/lib/auth/getAuthUser";
import { withErrorHandler } from "@/backend/lib/errors/withErrorHandler";

import Call from "@/backend/models/call";
import { pusher } from "@/backend/lib/pusher";

class RouteError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "RouteError";
    this.statusCode = statusCode;
  }
}

type SignalType = "offer" | "answer" | "ice-candidate";

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function validateSignal(
  body: unknown
):
  | {
      valid: true;
      signalType: SignalType;
      description?: {
        type: "offer" | "answer";
        sdp: string;
      };
      candidate?: {
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
        usernameFragment?: string | null;
      };
    }
  | { valid: false; message: string } {
  if (!isRecord(body)) {
    return { valid: false, message: "Invalid request body." };
  }

  const { signalType } = body;

  if (
    signalType !== "offer" &&
    signalType !== "answer" &&
    signalType !== "ice-candidate"
  ) {
    return { valid: false, message: "Invalid signal type." };
  }

  if (signalType === "offer" || signalType === "answer") {
    const description = body.description;

    if (
      !isRecord(description) ||
      description.type !== signalType ||
      typeof description.sdp !== "string" ||
      description.sdp.length === 0 ||
      description.sdp.length > 65_536
    ) {
      return {
        valid: false,
        message: "Invalid SDP description.",
      };
    }

    return {
      valid: true,
      signalType,
      description: {
        type: signalType,
        sdp: description.sdp,
      },
    };
  }

  const candidate = body.candidate;

  if (
    !isRecord(candidate) ||
    typeof candidate.candidate !== "string" ||
    candidate.candidate.length > 4096 ||
    !(
      candidate.sdpMid === null ||
      typeof candidate.sdpMid === "string"
    ) ||
    !(
      candidate.sdpMLineIndex === null ||
      (
        Number.isInteger(candidate.sdpMLineIndex) &&
        (candidate.sdpMLineIndex as number) >= 0
      )
    ) ||
    !(
      candidate.usernameFragment === undefined ||
      candidate.usernameFragment === null ||
      typeof candidate.usernameFragment === "string"
    )
  ) {
    return {
      valid: false,
      message: "Invalid ICE candidate.",
    };
  }

  return {
    valid: true,
    signalType,
    candidate: {
      candidate: candidate.candidate,
      sdpMid: candidate.sdpMid as string | null,
      sdpMLineIndex: candidate.sdpMLineIndex as number | null,
      ...(candidate.usernameFragment !== undefined
        ? {
            usernameFragment:
              candidate.usernameFragment as string | null,
          }
        : {}),
    },
  };
}

export const POST = withErrorHandler(
  async (request: NextRequest) => {
    await Connect();

    const authUser = await getAuthUser();

    if (!authUser?.userId) {
      throw new RouteError("Authentication required.", 401);
    }

    const segments = request.nextUrl.pathname
      .split("/")
      .filter(Boolean);

    const callId = segments.at(-2);

    if (!callId || !/^[a-f\d]{24}$/i.test(callId)) {
      throw new RouteError("Invalid call ID.", 400);
    }

    const body = await request.json().catch(() => null);

    const validation = validateSignal(body);

    if (!validation.valid) {
      throw new RouteError(validation.message, 400);
    }

    const senderId = authUser.userId.toString();

    const call = await Call.findById(callId)
      .select("_id callerId receiverId status")
      .lean();

    if (!call) {
      throw new RouteError("Call not found.", 404);
    }

    const callerId = call.callerId.toString();
    const receiverId = call.receiverId.toString();

    // Only the two participants can exchange signaling data.
    if (senderId !== callerId && senderId !== receiverId) {
      throw new RouteError(
        "You are not a participant in this call.",
        403
      );
    }

    // WebRTC signaling begins after the call is accepted.
    if (call.status !== "accepted") {
      throw new RouteError(
        "Signaling is allowed only for accepted calls.",
        409
      );
    }

    const targetId =
      senderId === callerId ? receiverId : callerId;

    await pusher.trigger(
      `private-user-${targetId}`,
      "call-signal",
      {
        callId: call._id.toString(),
        senderId,
        targetId,
        signalType: validation.signalType,
        ...(validation.description
          ? { description: validation.description }
          : {}),
        ...(validation.candidate
          ? { candidate: validation.candidate }
          : {}),
        sentAt: new Date().toISOString(),
      }
    );

    return NextResponse.json({
      success: true,
      message: "Signal delivered.",
    });
  }
);
