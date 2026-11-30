
import mongoose, { Types } from "mongoose";

import Call from "@/backend/models/call";
import CallReservation from "@/backend/models/CallReservation";

import { pusher } from "@/backend/lib/pusher";

import type {
  CallStatus,
  CallStateEvent,
  ICall,
} from "@/types/calling";

import { canTransitionCall } from "@/backend/lib/calling/call-state";

const RING_TIMEOUT_MS = 45_000;

export type CallAction =
  | "accept"
  | "reject"
  | "cancel"
  | "end";

type LifecycleResult = {
  call: ICall;
  changed: boolean;
  expired: boolean;
};

export class CallLifecycleError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "CallLifecycleError";
    this.statusCode = statusCode;
  }
}

function isValidObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

function isCallExpired(call: ICall): boolean {
  return (
    call.status === "ringing" &&
    Date.now() - new Date(call.startedAt).getTime() >=
      RING_TIMEOUT_MS
  );
}

function getNextStatus(action: CallAction): CallStatus {
  switch (action) {
    case "accept":
      return "accepted";

    case "reject":
      return "rejected";

    case "cancel":
      return "cancelled";

    case "end":
      return "ended";
  }
}

function validateActor(
  call: ICall,
  actorId: string,
  action: CallAction
) {
  const callerId = call.callerId.toString();
  const receiverId = call.receiverId.toString();

  if (action === "accept" || action === "reject") {
    if (actorId !== receiverId) {
      throw new CallLifecycleError(
        "Only the receiver can perform this action.",
        403
      );
    }

    return;
  }

  if (action === "cancel") {
    if (actorId !== callerId) {
      throw new CallLifecycleError(
        "Only the caller can cancel this call.",
        403
      );
    }

    return;
  }

  if (action === "end") {
    if (actorId !== callerId && actorId !== receiverId) {
      throw new CallLifecycleError(
        "You are not a participant in this call.",
        403
      );
    }
  }
}

async function releaseCallReservations(
  callId: Types.ObjectId,
  session: mongoose.ClientSession
) {
  await CallReservation.deleteMany({
    callId,
  }).session(session);
}

async function publishCallState(
  call: ICall,
  actorId: string
) {
  const event: CallStateEvent = {
    callId: call._id.toString(),
    conversationId: call.conversationId.toString(),
    status: call.status,
    actorId,
    version: call.version,
    occurredAt: new Date().toISOString(),
  };

  const participantIds = [
    call.callerId.toString(),
    call.receiverId.toString(),
  ];

  const results = await Promise.allSettled(
    participantIds.map((userId) =>
      pusher.trigger(
        `private-user-${userId}`,
        "call-state",
        event
      )
    )
  );

  for (const result of results) {
    if (result.status === "rejected") {
      console.error(
        "Call state event publish failed:",
        result.reason
      );
    }
  }
}

/**
 * Changes a call's state using an atomic conditional update.
 *
 * Only the authorized participant can perform the requested action.
 * A ringing call that has already exceeded its deadline is marked missed.
 */
export async function transitionCall({
  callId,
  actorId,
  action,
}: {
  callId: string;
  actorId: string;
  action: CallAction;
}): Promise<ICall> {
  if (!isValidObjectId(callId)) {
    throw new CallLifecycleError("Invalid call ID.", 400);
  }

  if (!isValidObjectId(actorId)) {
    throw new CallLifecycleError("Invalid user ID.", 401);
  }

  const callObjectId = new Types.ObjectId(callId);
  const actorObjectId = new Types.ObjectId(actorId);

  const session = await mongoose.startSession();

try {
  const result = await session.withTransaction(
    async (): Promise<LifecycleResult> => {
      const call = await Call.findById(callObjectId)
        .session(session);

      if (!call) {
        throw new CallLifecycleError(
          "Call not found.",
          404
        );
      }

      validateActor(
        call,
        actorObjectId.toString(),
        action
      );

      // An expired call must become missed.
      if (isCallExpired(call)) {
        const missedAt = new Date();

        const updateResult = await Call.updateOne(
          {
            _id: callObjectId,
            status: "ringing",
            version: call.version,
          },
          {
            $set: {
              status: "missed",
              endedAt: missedAt,
              endedBy: null,
            },
            $inc: {
              version: 1,
            },
          },
          { session }
        );

        if (updateResult.modifiedCount === 1) {
          await releaseCallReservations(
            callObjectId,
            session
          );

          const updatedCall = await Call.findById(
            callObjectId
          ).session(session);

          if (!updatedCall) {
            throw new CallLifecycleError(
              "Call could not be loaded after timeout.",
              500
            );
          }

          return {
            call: updatedCall,
            changed: true,
            expired: true,
          };
        }

        // Another operation may have won the race.
        const latestCall = await Call.findById(
          callObjectId
        ).session(session);

        if (!latestCall) {
          throw new CallLifecycleError(
            "Call not found.",
            404
          );
        }

        return {
          call: latestCall,
          changed: false,
          expired: false,
        };
      }

      const nextStatus = getNextStatus(action);

      if (!canTransitionCall(call.status, nextStatus)) {
        throw new CallLifecycleError(
          `Call cannot transition from ${call.status} to ${nextStatus}.`,
          409
        );
      }

      const now = new Date();

      const update: {
        $set: Record<string, unknown>;
        $inc: { version: number };
      } = {
        $set: {
          status: nextStatus,
        },
        $inc: {
          version: 1,
        },
      };

      if (action === "accept") {
        update.$set.answeredAt = now;
      }

      if (
        action === "reject" ||
        action === "cancel" ||
        action === "end"
      ) {
        update.$set.endedAt = now;
        update.$set.endedBy = actorObjectId;
      }

      const updateResult = await Call.updateOne(
        {
          _id: callObjectId,
          status: call.status,
          version: call.version,
        },
        update,
        { session }
      );

      if (updateResult.modifiedCount !== 1) {
        throw new CallLifecycleError(
          "The call was changed by another request. Please refresh its state.",
          409
        );
      }

      if (
        nextStatus === "rejected" ||
        nextStatus === "cancelled" ||
        nextStatus === "ended" ||
        nextStatus === "missed" ||
        nextStatus === "failed"
      ) {
        await releaseCallReservations(
          callObjectId,
          session
        );
      }

      const updatedCall = await Call.findById(
        callObjectId
      ).session(session);

      if (!updatedCall) {
        throw new CallLifecycleError(
          "Call could not be loaded after transition.",
          500
        );
      }

      return {
        call: updatedCall,
        changed: true,
        expired: false,
      };
    }
  );

  if (!result) {
    throw new CallLifecycleError(
      "Unable to update call.",
      500
    );
  }

  // Publish only after the transaction commits.
  if (result.changed) {
    const eventActorId = result.expired
      ? "system"
      : actorObjectId.toString();

    await publishCallState(
      result.call,
      eventActorId
    );
  }

  if (result.expired) {
    throw new CallLifecycleError(
      "This call has expired.",
      409
    );
  }

  // A concurrent operation won; don't report this action as successful.
  if (!result.changed) {
    throw new CallLifecycleError(
      "The call was changed by another request. Please refresh its state.",
      409
    );
  }

  return result.call;
} finally {
  await session.endSession();
}
}

/**
 * Called by the background timeout worker.
 *
 * Returns true only when this invocation successfully
 * changed the call from ringing to missed.
 */
export async function markCallMissed(
  callId: string
): Promise<boolean> {
  if (!isValidObjectId(callId)) {
    throw new CallLifecycleError(
      "Invalid call ID.",
      400
    );
  }

  const callObjectId = new Types.ObjectId(callId);
  const session = await mongoose.startSession();

  try {
    const result = await session.withTransaction(
      async (): Promise<LifecycleResult | null> => {
        const call = await Call.findById(callObjectId)
          .session(session);

        // Call doesn't exist or is no longer ringing.
        if (!call || call.status !== "ringing") {
          return null;
        }

        // The 45-second timeout hasn't elapsed yet.
        if (!isCallExpired(call)) {
          return null;
        }

        const now = new Date();

        const updateResult = await Call.updateOne(
          {
            _id: callObjectId,
            status: "ringing",
            version: call.version,
            startedAt: {
              $lte: new Date(now.getTime() - RING_TIMEOUT_MS),
            },
          },
          {
            $set: {
              status: "missed",
              endedAt: now,
              endedBy: null,
            },
            $inc: {
              version: 1,
            },
          },
          { session }
        );

        // Another operation may have changed the call first.
        if (updateResult.modifiedCount !== 1) {
          return null;
        }

        // Release both participants' active-call reservations.
        await releaseCallReservations(
          callObjectId,
          session
        );

        const updatedCall = await Call.findById(
          callObjectId
        ).session(session);

        if (!updatedCall) {
          throw new CallLifecycleError(
            "Call could not be loaded after timeout.",
            500
          );
        }

        return {
          call: updatedCall,
          changed: true,
          expired: true,
        };
      }
    );

    // No transition happened.
    if (!result?.changed) {
      return false;
    }

    // Publish only after the transaction commits.
    await publishCallState(
      result.call,
      "system"
    );

    return true;
  } finally {
    await session.endSession();
  }
}
