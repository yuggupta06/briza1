
import mongoose, { Schema, type Model } from "mongoose";
import { ICall } from "@/types/calling";


const CallSchema = new Schema<ICall>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
      immutable: true,
    },

    callerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    receiverId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    callType: {
      type: String,
      enum: ["audio", "video"],
      required: true,
      immutable: true,
    },

    status: {
      type: String,
      enum: [
        "ringing",
        "accepted",
        "rejected",
        "missed",
        "ended",
        "failed",
        "cancelled"
      ],
      default: "ringing",
      required: true,
    },

    startedAt: {
      type: Date,
      default: Date.now,
      required: true,
      immutable: true,
    },

    answeredAt: {
      type: Date,
      default: null,
    },

    endedAt: {
      type: Date,
      default: null,
    },

    endedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    version: {
      type: Number,
      default: 0,
      min: 0,
    },

    idempotencyKey: {
      type: String,
      required: true,
      maxlength: 128,
      immutable: true,
    },
  },
  {
    timestamps: true,
  }
);

/**
 * Call history for a conversation.
 */
CallSchema.index({
  conversationId: 1,
  createdAt: -1,
});

/**
 * Caller and receiver call history.
 */
CallSchema.index({
  callerId: 1,
  createdAt: -1,
});

CallSchema.index({
  receiverId: 1,
  createdAt: -1,
});

/**
 * Efficient lookup of calls that are still ringing.
 */
CallSchema.index({
  status: 1,
  startedAt: 1,
});

/**
 * A caller cannot create two calls with the same
 * idempotency key.
 */
CallSchema.index(
  {
    callerId: 1,
    idempotencyKey: 1,
  },
  {
    unique: true,
  }
);

const Call: Model<ICall> =
  mongoose.models.Call ||
  mongoose.model<ICall>("Call", CallSchema);

export default Call;
