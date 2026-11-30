
import mongoose, { Types } from "mongoose";

import Call from "@/backend/models/call";
import CallReservation from "@/backend/models/CallReservation";
import Conversation from "@/backend/models/conversation";
import User from "@/backend/models/user";

import { pusher } from "@/backend/lib/pusher";

import type {
  CallRecord,
  CallType,
  ICall,
} from "@/types/calling";

import { isTerminalCallStatus } from "@/backend/lib/calling/call-state";
import { PopulatedUserType } from "@/types/user";

const RING_TIMEOUT_MS = 45_000;

class CallServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "CallServiceError";
    this.statusCode = statusCode;
  }
}

function toCallRecord(call: ICall): CallRecord {
  return {
    _id: call._id.toString(),
    conversationId: call.conversationId.toString(),
    callerId: call.callerId.toString(),
    receiverId: call.receiverId.toString(),
    callType: call.callType,
    status: call.status,
    startedAt: new Date(call.startedAt).toISOString(),
    answeredAt: call.answeredAt
      ? new Date(call.answeredAt).toISOString()
      : null,
    endedAt: call.endedAt
      ? new Date(call.endedAt).toISOString()
      : null,
    endedBy: call.endedBy?.toString() ?? null,
    version: call.version,
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: number }).code === 11000
  );
}

async function clearStaleReservations(
  userIds: Types.ObjectId[],
  session: mongoose.ClientSession
) {
  const reservations = await CallReservation.find({
    userId: { $in: userIds },
  }).session(session);

  const now = Date.now();

  for (const reservation of reservations) {
    const call = await Call.findById(reservation.callId).session(session);

    if (!call) {
      await CallReservation.deleteOne({
        _id: reservation._id,
      }).session(session);

      continue;
    }

    if (
      call.status === "ringing" &&
      now - new Date(call.startedAt).getTime() >= RING_TIMEOUT_MS
    ) {
      await Call.updateOne(
        {
          _id: call._id,
          status: "ringing",
          version: call.version,
        },
        {
          $set: {
            status: "missed",
            endedAt: new Date(),
          },
          $inc: {
            version: 1,
          },
        },
        { session }
      );

      await CallReservation.deleteMany({
        callId: call._id,
      }).session(session);

      continue;
    }

    if (isTerminalCallStatus(call.status)) {
      await CallReservation.deleteMany({
        callId: call._id,
      }).session(session);

      continue;
    }

    throw new CallServiceError(
      "One of the participants is already in another call.",
      409
    );
  }
}

async function publishIncomingCall(
  call: ICall,
  callerId: string
) {
  // Profile information belongs to User, not ICall.
  const caller = await User.findById(callerId)
    .select("username imageUrl")
    .lean<PopulatedUserType>();

  await pusher.trigger(
    `private-user-${call.receiverId.toString()}`,
    "incoming-call",
    {
      callId: call._id.toString(),
      conversationId: call.conversationId.toString(),
      callerId,
      callerUsername: caller?.username ?? "Unknown user",
      callerAvatar: caller?.imageUrl ?? null,
      callType: call.callType,
      startedAt: new Date(call.startedAt).toISOString(),
    }
  );
}

export async function createCall({
  callerId,
  conversationId,
  callType,
  idempotencyKey,
}: {
  callerId: string;
  conversationId: string;
  callType: CallType;
  idempotencyKey: string;
}): Promise<CallRecord> {
  if (!/^[a-f\d]{24}$/i.test(callerId)) {
    throw new CallServiceError("Invalid caller.", 401);
  }

  if (!/^[a-f\d]{24}$/i.test(conversationId)) {
    throw new CallServiceError("Invalid conversation.", 400);
  }

  const callerObjectId = new Types.ObjectId(callerId);
  const conversationObjectId = new Types.ObjectId(conversationId);

  const normalizedCallerId = callerObjectId.toString();
  const normalizedConversationId = conversationObjectId.toString();

  const session = await mongoose.startSession();

  let resultingCall: ICall | null = null;
  let shouldNotifyReceiver = false;

  try {
    await session.withTransaction(async () => {
      // Reset values if MongoDB retries this transaction callback.
      resultingCall = null;
      shouldNotifyReceiver = false;

      const conversation = await Conversation.findById(
        conversationObjectId
      ).session(session);

      if (!conversation) {
        throw new CallServiceError("Conversation not found.", 404);
      }

      const participantIds = conversation.participants.map(
        (id: Types.ObjectId) => id.toString()
      );

      if (participantIds.length !== 2) {
        throw new CallServiceError(
          "Calling is currently supported only in one-to-one conversations.",
          400
        );
      }

      if (!participantIds.includes(normalizedCallerId)) {
        throw new CallServiceError(
          "You are not a participant in this conversation.",
          403
        );
      }

      const receiverId = participantIds.find(
        (id: string) => id !== normalizedCallerId
      );

      if (!receiverId) {
        throw new CallServiceError(
          "Could not identify the receiver.",
          400
        );
      }

      const receiverObjectId = new Types.ObjectId(receiverId);

      // Idempotency: a retry must not create another call.
      const existingCall = await Call.findOne({
        callerId: callerObjectId,
        idempotencyKey,
      }).session(session);

      if (existingCall) {
        const sameRequest =
          existingCall.conversationId.toString() ===
            normalizedConversationId &&
          existingCall.receiverId.toString() === receiverId &&
          existingCall.callType === callType;

        if (!sameRequest) {
          throw new CallServiceError(
            "This idempotency key was already used for a different call.",
            409
          );
        }

        resultingCall = existingCall;
        shouldNotifyReceiver = existingCall.status === "ringing";

        return;
      }

      await clearStaleReservations(
        [callerObjectId, receiverObjectId],
        session
      );

      const [createdCall] = await Call.create(
        [
          {
            conversationId: conversationObjectId,
            callerId: callerObjectId,
            receiverId: receiverObjectId,
            callType,
            status: "ringing",
            startedAt: new Date(),
            answeredAt: null,
            endedAt: null,
            endedBy: null,
            version: 1,
            idempotencyKey,
          },
        ],
        { session }
      );

      // Reserve both participants atomically with call creation.
      await CallReservation.create(
        [
          {
            userId: callerObjectId,
            callId: createdCall._id,
          },
          {
            userId: receiverObjectId,
            callId: createdCall._id,
          },
        ],
        { session,
            ordered:true
         }
      );

      resultingCall = createdCall;
      shouldNotifyReceiver = true;
    });

    if (!resultingCall) {
      throw new CallServiceError("Unable to create call.", 500);
    }

    // Publish only after the transaction commits.
    if (shouldNotifyReceiver) {
      try {
        await publishIncomingCall(
          resultingCall,
          normalizedCallerId
        );
      } catch (error) {
        console.error("Incoming call event publish failed:", error);
      }
    }

    return toCallRecord(resultingCall);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      // Distinguish an idempotent retry from a competing reservation.
      const existingCall = await Call.findOne({
        callerId: callerObjectId,
        idempotencyKey,
      });

      if (existingCall) {
        const conversation = await Conversation.findById(
          conversationObjectId
        ).select("participants");

        const participantIds =
          conversation?.participants.map(
            (id: Types.ObjectId) => id.toString()
          ) ?? [];

        const expectedReceiverId = participantIds.find(
          (id: string) => id !== normalizedCallerId
        );

        const sameRequest =
          existingCall.conversationId.toString() ===
            normalizedConversationId &&
          existingCall.receiverId.toString() === expectedReceiverId &&
          existingCall.callType === callType &&
          participantIds.includes(normalizedCallerId);

        if (!sameRequest) {
          throw new CallServiceError(
            "This idempotency key was already used for a different call.",
            409
          );
        }

        // Retry the notification if the original Pusher publish failed.
        if (existingCall.status === "ringing") {
          try {
            await publishIncomingCall(
              existingCall,
              normalizedCallerId
            );
          } catch (publishError) {
            console.error(
              "Incoming call retry publish failed:",
              publishError
            );
          }
        }

        return toCallRecord(existingCall);
      }

      throw new CallServiceError(
        "One of the participants is already in another call.",
        409
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }
}
