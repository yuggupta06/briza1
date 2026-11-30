
import { NextResponse } from "next/server";

import { getAuthUser } from "@/backend/lib/auth/getAuthUser";
import { Connect } from "@/backend/lib/dbConnect";
import { withErrorHandler } from "@/backend/lib/errors/withErrorHandler";

import { markCallMissed } from "@/backend/lib/calling/call-lifecycle";
import Call from "@/backend/models/call";
import CallReservation from "@/backend/models/CallReservation";
import User from "@/backend/models/user";
import type {
    CallRecord,
    ICall,
    IncomingCallEvent,
} from "@/types/calling";
import { PopulatedUserType } from "@/types/user";

class RouteError extends Error {
    statusCode: number;

    constructor(message: string, statusCode: number) {
        super(message);
        this.name = "RouteError";
        this.statusCode = statusCode;
    }
}

function serializeCall(call: ICall): CallRecord {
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

async function serializeIncomingCall(
    call: ICall
): Promise<IncomingCallEvent> {
    const caller = await User.findById(call.callerId)
        .select("username imageUrl")
        .lean<PopulatedUserType>();

    return {
        callId: call._id.toString(),
        conversationId: call.conversationId.toString(),
        callerId: call.callerId.toString(),
        callerUsername: caller?.username ?? "Unknown user",
        callerAvatar: caller?.imageUrl ?? null,
        callType: call.callType,
        startedAt: new Date(call.startedAt).toISOString(),
    };
}

function emptyResponse() {
    return NextResponse.json({
        success: true,
        activeCall: null,
        incomingCall: null,
    });
}

export const GET = withErrorHandler(async () => {
    await Connect();

    const authUser = await getAuthUser();

    if (!authUser?.userId) {
        throw new RouteError("Authentication required.", 401);
    }

    const userId = authUser.userId.toString();

    const reservation = await CallReservation.findOne({
        userId,
    }).lean();

    if (!reservation) {
        return emptyResponse();
    }

    let call = await Call.findOne({
        _id: reservation.callId,
        $or: [
            { callerId: userId },
            { receiverId: userId },
        ],
    }).lean();

    if (!call) {
        await CallReservation.deleteOne({
            _id: reservation._id,
            userId,
        });

        return emptyResponse();
    }

    // Only ringing calls have a recoverable UI.
    if (call.status === "ringing") {
        const expired =
            Date.now() - new Date(call.startedAt).getTime() >= 45_000;

        if (expired) {
            await markCallMissed(call._id.toString());

            // Re-read because accepting and timing out can race.
            call = await Call.findById(call._id).lean();

            if (!call || call.status !== "ringing") {
                return emptyResponse();
            }

            // A ringing call that is still present after the timeout check
            // should not be restored if its original deadline has passed.
            if (
                Date.now() - new Date(call.startedAt).getTime() >= 45_000
            ) {
                return emptyResponse();
            }
        }

        const isCaller = call.callerId.toString() === userId;
        const isReceiver = call.receiverId.toString() === userId;

        if (isReceiver) {
            return NextResponse.json({
                success: true,
                activeCall: null,
                incomingCall: await serializeIncomingCall(call),
            });
        }

        if (isCaller) {
            return NextResponse.json({
                success: true,
                activeCall: serializeCall(call),
                incomingCall: null,
            });
        }

        return emptyResponse();
    }

    // An accepted call's WebRTC connection cannot be recovered after
    // refresh. Do not end it from this GET request: another tab or a
    // provider remount could otherwise terminate a still-live call.
    //
    // The pagehide end request and heartbeat fallback handle disconnects.
    if (call.status === "accepted") {
        return NextResponse.json({
            success: true,
            activeCall: null,
            incomingCall: null,
        });
    }

    // A terminal call should not retain reservations.
    await CallReservation.deleteMany({
        callId: call._id,
    });

    return emptyResponse();
});
