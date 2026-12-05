
import  { Schema, model, models } from "mongoose";

const SavedPostSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    post: {
      type: Schema.Types.ObjectId,
      ref: "Post",
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// A user can save a particular post only once.
SavedPostSchema.index(
  { user: 1, post: 1 },
  { unique: true }
);

// Efficient cursor-based pagination by save date.
SavedPostSchema.index({
  user: 1,
  createdAt: -1,
  _id: -1,
});

const SavedPost =
  models.SavedPost ||
  model("SavedPost", SavedPostSchema);

export default SavedPost;
