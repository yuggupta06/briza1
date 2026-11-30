import mongoose from "mongoose";

export type CallType = "audio" | "video";

export type CallStatus =
  | "ringing"
  | "accepted"
  | "rejected"
  | "missed"
  | "ended"
  | "failed"
  | "cancelled";

export type CallParticipantRole = "caller" | "receiver";

// This is for actual call record in mongoDB
export interface ICall {
    _id:mongoose.Types.ObjectId
  conversationId: mongoose.Types.ObjectId;
  callerId: mongoose.Types.ObjectId;
  receiverId: mongoose.Types.ObjectId;

  callType: CallType;

  status:CallStatus;

  startedAt: Date;
  answeredAt: Date | null;
  endedAt: Date | null;
  endedBy: mongoose.Types.ObjectId | null;

  /**
   * Incremented on every successful state transition.
   * Helps clients ignore stale or out-of-order events.
   */
  version: number;

  /**
   * Unique per caller to make call creation idempotent.
   */
  idempotencyKey: string;

  createdAt: Date;
  updatedAt: Date;
}
export interface CallRecord {
  _id: string;
  conversationId: string;
  callerId: string;
  receiverId: string;
  callType: CallType;
  status: CallStatus;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  endedBy: string | null;
  version: number;
}

export interface CreateCallInput {
  conversationId: string;
  callType: CallType;
  idempotencyKey: string;
}

export interface CallActionResponse {
  success: true;
  call: CallRecord;
}

export interface CallErrorResponse {
  success: false;
  message: string;
}

export interface IncomingCallEvent {
  callId: string;
  conversationId: string;
  callerId: string;
  callerUsername: string;
  callerAvatar: string | null;
  callType: CallType;
  startedAt: string;
}

export interface CallStateEvent {
  callId: string;
  conversationId: string;
  status: CallStatus;
  actorId: string;
  version: number;
  occurredAt: string;
}

/**
 * Signaling messages are transient.
 * Do not persist these payloads in MongoDB.
 */
export interface CallOfferSignal {
  callId: string;
  senderId: string;
  targetId: string;
  description: RTCSessionDescriptionInit;
  sequence: number;
}

export interface CallAnswerSignal {
  callId: string;
  senderId: string;
  targetId: string;
  description: RTCSessionDescriptionInit;
  sequence: number;
}

export interface CallIceCandidateSignal {
  callId: string;
  senderId: string;
  targetId: string;
  candidate: RTCIceCandidateInit;
  sequence: number;
}


export type CallSignalType =
  | "offer"
  | "answer"
  | "ice-candidate";

export interface CallSignalEvent {
  callId: string;
  senderId: string;
  targetId: string;
  signalType: CallSignalType;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  sentAt: string;
}