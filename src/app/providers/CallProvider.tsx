
"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,

} from "react";
import Image from "next/image";
import axios from "axios";
import { Phone, PhoneOff, X } from "lucide-react";
import { useRealtime } from "@/app/providers/RealtimeProvider";
import ActiveCall from "@/app/components/Calling/ActiveCall";

import type {
    CallRecord,
    CallType,
    IncomingCallEvent,
    CallStateEvent,
} from "@/types/calling";
import { useCallRingtone } from "../hooks/calling/useCallRingtone";

interface CallContextValue {
    call: CallRecord | null;
    incomingCall: IncomingCallEvent | null;
    isStartingCall: boolean;
    callError: string | null;

    startCall: (
        conversationId: string,
        callType: CallType
    ) => Promise<CallRecord>;

    acceptIncomingCall: () => Promise<void>;
    rejectIncomingCall: () => Promise<void>;
    cancelOutgoingCall: () => Promise<void>;
}

const CallContext = createContext<CallContextValue | null>(null);


interface CallProviderProps {
    userId: string | null;
    children: ReactNode;
}

function createIdempotencyKey(): string {
    const cryptoApi = globalThis.crypto;

    if (cryptoApi?.randomUUID) {
        return cryptoApi.randomUUID();
    }

    if (cryptoApi?.getRandomValues) {
        const bytes = new Uint8Array(16);

        cryptoApi.getRandomValues(bytes);

        // UUID version 4
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;

        const hex = Array.from(bytes, (byte) =>
            byte.toString(16).padStart(2, "0")
        ).join("");

        return [
            hex.slice(0, 8),
            hex.slice(8, 12),
            hex.slice(12, 16),
            hex.slice(16, 20),
            hex.slice(20),
        ].join("-");
    }

    throw new Error("Secure UUID generation is unavailable.");
}
function getErrorMessage(error: unknown): string {
    if (axios.isAxiosError(error)) {
        return (
            error.response?.data?.message ??
            error.message ??
            "Something went wrong."
        );
    }

    return error instanceof Error
        ? error.message
        : "Something went wrong.";
}

const TERMINAL_STATUSES = new Set([
    "rejected",
    "missed",
    "ended",
    "failed",
    "cancelled",
]);

export function CallProvider({
    userId,
    children,
}: CallProviderProps) {
    const { subscribe } = useRealtime();

    const [call, setCall] = useState<CallRecord | null>(null);
    const [incomingCall, setIncomingCall] =
        useState<IncomingCallEvent | null>(null);

    const [isStartingCall, setIsStartingCall] = useState(false);
    const [callError, setCallError] = useState<string | null>(null);

    // Synchronous references for Pusher events and duplicate actions.
    const callRef = useRef<CallRecord | null>(null);
    const incomingCallRef = useRef<IncomingCallEvent | null>(null);

    const actionInProgressRef = useRef(false);

    // Hook for ringtones for calls
    const { startRingtone, stopRingtone } = useCallRingtone();

    const updateCall = useCallback(
        (nextCall: CallRecord | null) => {
            callRef.current = nextCall;
            setCall(nextCall);
        },
        []
    );

    const updateIncomingCall = useCallback(
        (nextCall: IncomingCallEvent | null) => {
            incomingCallRef.current = nextCall;
            setIncomingCall(nextCall);
        },
        []
    );

    // --------------------------------------------------
    // 1. Clear local state when authenticated user changes
    // --------------------------------------------------

    useEffect(() => {
        updateCall(null);
        updateIncomingCall(null);

        setCallError(null);
        setIsStartingCall(false);

        actionInProgressRef.current = false;
    }, [userId, updateCall, updateIncomingCall]);

    // --------------------------------------------------
    // 2. Incoming call notification
    // --------------------------------------------------

    useEffect(() => {
        if (!userId) return;

        return subscribe("incoming-call", (event) => {
            // Ignore duplicate events and calls while already occupied.
            if (callRef.current || incomingCallRef.current) {
                return;
            }

            updateIncomingCall(event);
            startRingtone("incoming");
            setCallError(null);
        });
    }, [userId, subscribe, updateIncomingCall, startRingtone]);

    // --------------------------------------------------
    // 3. Call lifecycle updates
    // --------------------------------------------------


    useEffect(() => {
        if (!userId) return;

        return subscribe("call-state", (event: CallStateEvent) => {
            // Stop ringing on BOTH participants' devices when the call connects.
            if (event.status === "accepted") {
                stopRingtone();
            }
            const currentCall = callRef.current;
            const pendingIncoming = incomingCallRef.current;

            // Case 1: This device already has the call.
            if (currentCall?._id === event.callId) {
                if (event.version <= currentCall.version) {
                    return;
                }

                if (TERMINAL_STATUSES.has(event.status)) {
                    stopRingtone();
                    updateCall(null);
                    updateIncomingCall(null);
                    setCallError(null);
                    return;
                }

                updateCall({
                    ...currentCall,
                    status: event.status,
                    version: event.version,
                    ...(event.status === "accepted"
                        ? { answeredAt: event.occurredAt }
                        : {}),
                });

                return;
            }

            // Case 2: This device has an incoming call modal.
            if (pendingIncoming?.callId === event.callId) {
                if (
                    TERMINAL_STATUSES.has(event.status) ||
                    event.status === "accepted"
                ) {
                    stopRingtone()
                    updateIncomingCall(null);
                    setCallError(null);
                }
            }
        });
    }, [userId, subscribe, updateCall, updateIncomingCall, stopRingtone]);

    useEffect(() => {
        if (call?.status === "accepted") {
            stopRingtone();
        }
    }, [call?.status, stopRingtone]);

    // --------------------------------------------------
    // 4. Recover call state after refresh
    // --------------------------------------------------

    useEffect(() => {
        if (!userId) return;

        let cancelled = false;

        async function recoverActiveCall() {
            try {
                const response = await axios.get("/api/calls/active", {
                    withCredentials: true,
                });

                if (cancelled) return;

                const recoveredCall: CallRecord | null =
                    response.data?.activeCall ?? null;

                const recoveredIncomingCall: IncomingCallEvent | null =
                    response.data?.incomingCall ?? null;

                // Do not overwrite a Pusher event received while
                // the recovery request was running.
                if (callRef.current || incomingCallRef.current) {
                    return;
                }

                if (recoveredIncomingCall) {
                    updateIncomingCall(recoveredIncomingCall);
                    return;
                }

                if (recoveredCall?.status === "ringing") {
                    updateCall(recoveredCall);
                    return;
                }

                // An accepted call cannot restore its old WebRTC connection.
                // It must be ended by the refresh/disconnect handling.
            } catch (error) {
                if (!cancelled) {
                    console.error("Active call recovery failed:", error);
                }
            }
        }

        void recoverActiveCall();

        return () => {
            cancelled = true;
        };
    }, [userId, updateCall, updateIncomingCall]);

    // --------------------------------------------------
    // 5. Start outgoing call
    // --------------------------------------------------

    const startCall = useCallback(
        async (
            conversationId: string,
            callType: CallType
        ): Promise<CallRecord> => {
            if (!userId) {
                throw new Error("You must be logged in to make a call.");
            }

            if (callRef.current || incomingCallRef.current) {
                throw new Error("You already have an active call.");
            }

            if (actionInProgressRef.current) {
                throw new Error("A call action is already in progress.");
            }

            actionInProgressRef.current = true;
            setIsStartingCall(true);
            setCallError(null);
            startRingtone("outgoing");

            try {
                const response = await axios.post(
                    "/api/calls",
                    {
                        conversationId,
                        callType,
                        idempotencyKey: createIdempotencyKey(),
                    },
                    { withCredentials: true }
                );

                const createdCall: CallRecord = response.data.call;

                updateCall(createdCall);

                return createdCall;
            } catch (error) {
                stopRingtone();
                const message = getErrorMessage(error);
                setCallError(message);
                throw error;
            } finally {
                actionInProgressRef.current = false;
                setIsStartingCall(false);
            }
        },
        [userId, startRingtone, updateCall, stopRingtone]
    );

    // --------------------------------------------------
    // 6. Accept incoming call
    // --------------------------------------------------

    const acceptIncomingCall = useCallback(async () => {
        const pendingCall = incomingCallRef.current;

        if (!pendingCall) return;
        if (actionInProgressRef.current) return;

        actionInProgressRef.current = true;
        setCallError(null);

        try {
            const response = await axios.post(
                `/api/calls/${pendingCall.callId}/action`,
                { action: "accept" },
                { withCredentials: true }
            );

            const acceptedCall: CallRecord = response.data.call;
            stopRingtone();

            updateCall(acceptedCall);
            updateIncomingCall(null);
        } catch (error) {
            setCallError(getErrorMessage(error));
            throw error;
        } finally {
            actionInProgressRef.current = false;
        }
    }, [stopRingtone, updateCall, updateIncomingCall]);

    // --------------------------------------------------
    // 7. Reject incoming call
    // --------------------------------------------------

    const rejectIncomingCall = useCallback(async () => {
        const pendingCall = incomingCallRef.current;

        if (!pendingCall) return;
        if (actionInProgressRef.current) return;

        actionInProgressRef.current = true;

        try {
            await axios.post(
                `/api/calls/${pendingCall.callId}/action`,
                { action: "reject" },
                { withCredentials: true }
            );
            stopRingtone();
            updateIncomingCall(null);
        } catch (error) {
            setCallError(getErrorMessage(error));
            throw error;
        } finally {
            actionInProgressRef.current = false;
        }
    }, [stopRingtone, updateIncomingCall]);

    // --------------------------------------------------
    // 8. Cancel outgoing call
    // --------------------------------------------------

    const cancelOutgoingCall = useCallback(async () => {
        const currentCall = callRef.current;

        if (!currentCall || currentCall.status !== "ringing") {
            return;
        }

        if (actionInProgressRef.current) return;

        actionInProgressRef.current = true;

        try {
            await axios.post(
                `/api/calls/${currentCall._id}/action`,
                { action: "cancel" },
                { withCredentials: true }
            );
            stopRingtone()
            updateCall(null);
        } catch (error) {
            setCallError(getErrorMessage(error));
            throw error;
        } finally {
            actionInProgressRef.current = false;
        }
    }, [stopRingtone, updateCall]);

    // --------------------------------------------------
    // 9. Call ended
    // --------------------------------------------------

    const handleCallEnded = useCallback(() => {
        stopRingtone();

        updateCall(null);
        updateIncomingCall(null);
        setCallError(null);
    }, [updateCall, updateIncomingCall, stopRingtone]);

    return (
        <CallContext.Provider
            value={{
                call,
                incomingCall,
                isStartingCall,
                callError,
                startCall,
                acceptIncomingCall,
                rejectIncomingCall,
                cancelOutgoingCall,
            }}
        >
            {children}

            {/* Incoming call UI */}
            {incomingCall && (
                <div className="fixed inset-0 z-110 flex items-center justify-center bg-black/60 p-4">
                    <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl dark:bg-zinc-900">
                        {incomingCall.callerAvatar ? (
                            <Image
                                src={incomingCall.callerAvatar}
                                alt={incomingCall.callerUsername}
                                width={80}
                                height={80}
                                className="mx-auto mb-4 h-20 w-20 rounded-full object-cover"
                            />
                        ) : (
                            <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-purple-100 dark:bg-purple-950">
                                <Phone className="h-8 w-8 text-purple-600 cursor-pointer" />
                            </div>
                        )}

                        <h2 className="text-xl font-semibold text-zinc-900 dark:text-white">
                            {incomingCall.callerUsername}
                        </h2>

                        <p className="mt-2 text-sm text-zinc-500">
                            Incoming {incomingCall.callType} call
                        </p>

                        {callError && (
                            <p className="mt-3 text-sm text-red-500">
                                {callError}
                            </p>
                        )}

                        <div className="mt-7 flex justify-center gap-8">
                            <button
                                type="button"
                                onClick={() =>
                                    void rejectIncomingCall().catch(() => { })
                                }
                                className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white transition hover:bg-red-600"
                                aria-label="Reject call"
                            >
                                <PhoneOff className="h-6 w-6 cursor-pointer" />
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    void acceptIncomingCall().catch(() => { })
                                }
                                className="flex h-14 w-14 items-center justify-center rounded-full bg-green-500 text-white transition hover:bg-green-600"
                                aria-label="Accept call"
                            >
                                <Phone className="h-6 w-6 cursor-pointer" />
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Outgoing ringing UI */}
            {call?.status === "ringing" && (
                <div className="fixed inset-0 z-105 flex items-center justify-center bg-black/70 p-4">
                    <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl dark:bg-zinc-900">
                        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-purple-100 dark:bg-purple-950">
                            <Phone className="h-7 w-7 animate-pulse text-purple-600 cursor-pointer" />
                        </div>

                        <h2 className="text-xl font-semibold text-zinc-900 dark:text-white">
                            Calling...
                        </h2>

                        <p className="mt-2 text-sm text-zinc-500">
                            Waiting for the other person to answer
                        </p>

                        {callError && (
                            <p className="mt-3 text-sm text-red-500">
                                {callError}
                            </p>
                        )}

                        <button
                            type="button"
                            onClick={() =>
                                void cancelOutgoingCall().catch(() => { })
                            }
                            className="mx-auto mt-7 flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white transition hover:bg-red-600"
                            aria-label="Cancel call"
                        >
                            <X className="h-6 w-6" />
                        </button>
                    </div>
                </div>
            )}

            {/* Active audio/video call */}
            {call?.status === "accepted" && userId && (
                <ActiveCall
                    key={call._id}
                    call={call}
                    currentUserId={userId}
                    subscribe={subscribe}
                    onCallEnded={handleCallEnded}
                />
            )}
        </CallContext.Provider>
    );
}

export function useCallManager() {
    const context = useContext(CallContext);

    if (!context) {
        throw new Error(
            "useCallManager must be used inside CallProvider"
        );
    }

    return context;
}
