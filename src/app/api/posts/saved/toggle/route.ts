
import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";

import { getAuthUser } from "@/backend/lib/auth/getAuthUser";
import { Connect } from "@/backend/lib/dbConnect";
import { withErrorHandler } from "@/backend/lib/errors/withErrorHandler";

import Post from "@/backend/models/post";
import SavedPost from "@/backend/models/savedPost";
import "@/backend/models/user";

export const POST = withErrorHandler(async (req: NextRequest) => {
  await Connect();

  const { userId } = await getAuthUser();
  const { postId } = await req.json();

  if (!mongoose.isValidObjectId(userId)) {
    return NextResponse.json(
      { success: false, message: "Unauthorized" },
      { status: 401 }
    );
  }

  if (!mongoose.isValidObjectId(postId)) {
    return NextResponse.json(
      { success: false, message: "Invalid post ID" },
      { status: 400 }
    );
  }

  // Fetch the post data needed by the frontend caches.
  const post = await Post.findOne({
    _id: postId,
    deleted: false,
  })
    .select(
      "_id author postUrl postType likesCount commentsCount caption createdAt"
    )
    .populate("author", "username imageUrl")
    .lean();

  if (!post) {
    return NextResponse.json(
      { success: false, message: "Post not found" },
      { status: 404 }
    );
  }

  // Try removing the existing saved post.
  const removed = await SavedPost.findOneAndDelete({
    user: userId,
    post: postId,
  });

  if (removed) {
    return NextResponse.json({
      success: true,
      isSaved: false,
      post: {
        ...post,
        isSaved: false,
        savedAt: null,
      },
      message: "Post removed from saved items",
    });
  }

  // Otherwise, save the post.
  try {
    const saved = await SavedPost.create({
      user: userId,
      post: postId,
    });

    return NextResponse.json({
      success: true,
      isSaved: true,
      post: {
        ...post,
        isSaved: true,
        savedAt: saved.createdAt,
      },
      message: "Post saved successfully",
    });
  } catch (error) {
    if (
      error instanceof mongoose.mongo.MongoServerError &&
      error.code === 11000
    ) {
      // It may already have been saved by another request.
      const existingSavedPost = await SavedPost.findOne({
        user: userId,
        post: postId,
      }).lean();

      return NextResponse.json({
        success: true,
        isSaved: true,
        post: {
          ...post,
          isSaved: true,
          savedAt: (Array.isArray(existingSavedPost)
            ? existingSavedPost[0]?.createdAt
            : existingSavedPost?.createdAt) ?? null,
        },
        message: "Post is already saved",
      });
    }

    throw error;
  }
});
