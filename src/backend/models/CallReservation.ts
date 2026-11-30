
import mongoose, {
  Schema,
  Types,
  type Model,
} from "mongoose";

export interface ICallReservation {
  userId: Types.ObjectId;
  callId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CallReservationSchema = new Schema<ICallReservation>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    callId: {
      type: Schema.Types.ObjectId,
      ref: "Call",
      required: true,
      immutable: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Critical: one reservation per user.
CallReservationSchema.index(
  { userId: 1 },
  { unique: true }
);

// Useful when releasing both participants' reservations.
CallReservationSchema.index({ callId: 1 });

const CallReservation: Model<ICallReservation> =
  (mongoose.models.CallReservation as Model<ICallReservation>) ||
  mongoose.model<ICallReservation>(
    "CallReservation",
    CallReservationSchema
  );

export default CallReservation;
