
import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";

import { getAuthUser } from "@/backend/lib/auth/getAuthUser";
import { Connect } from "@/backend/lib/dbConnect";
import { withErrorHandler } from "@/backend/lib/errors/withErrorHandler";

import Like from "@/backend/models/like";
import Post from "@/backend/models/post";
import SavedPost from "@/backend/models/savedPost";

const PAGE_SIZE = 7;

export const GET = withErrorHandler(async (request: NextRequest) => {
  await Connect();

  const { userId } = await getAuthUser();

  const cursor = request.nextUrl.searchParams.get("cursor");

  // Cursor format: createdAt_timestamp_id
  let cursorDate: Date | null = null;
  let cursorId: mongoose.Types.ObjectId | null = null;

  if (cursor) {
    const [timestamp, id] = cursor.split("_");

    const parsedTimestamp = Number(timestamp);

    if (
      !Number.isFinite(parsedTimestamp) ||
      !mongoose.isValidObjectId(id)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid cursor.",
        },
        { status: 400 }
      );
    }

    cursorDate = new Date(parsedTimestamp);
    cursorId = new mongoose.Types.ObjectId(id);

    if (Number.isNaN(cursorDate.getTime())) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid cursor.",
        },
        { status: 400 }
      );
    }
  }

  // Fetch saved records, newest first.
  const savedFilter: Record<string, unknown> = {
    user: userId,
  };

  if (cursorDate && cursorId) {
    savedFilter.$or = [
      {
        createdAt: { $lt: cursorDate },
      },
      {
        createdAt: cursorDate,
        _id: { $lt: cursorId },
      },
    ];
  }

  const savedRecords = await SavedPost.find(savedFilter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(PAGE_SIZE + 1)
    .select("_id post createdAt")
    .lean();

  const hasMore = savedRecords.length > PAGE_SIZE;

  const pageRecords = savedRecords.slice(0, PAGE_SIZE);

  const postIds = pageRecords.map((saved) => saved.post);

  // Fetch the actual posts.
  const posts = await Post.find({
    _id: { $in: postIds },
    deleted: false,
  })
    .populate("author", "_id username imageUrl")
    .lean();

  // Map posts back to their original saved-record order.
  const postMap = new Map(
    posts.map((post) => [String(post._id), post])
  );

  const orderedPosts = pageRecords
    .map((saved) => {
      const post = postMap.get(String(saved.post));

      if (!post) return null;

      return {
        ...post,
        isSaved: true,
        savedAt: saved.createdAt,
      };
    })
    .filter((post) => post !== null);

  // Fetch likes for the current page.
  const likes = await Like.find({
    author: userId,
    post: {
      $in: orderedPosts.map((post) => post._id),
    },
  })
    .select("post")
    .lean();

  const likedPostIds = new Set(
    likes.map((like) => String(like.post))
  );

  const formattedPosts = orderedPosts.map((post) => ({
    ...post,
    isLiked: likedPostIds.has(String(post._id)),
  }));

  const lastRecord = pageRecords[pageRecords.length - 1];

  return NextResponse.json({
    success: true,
    posts: formattedPosts,
    pagination: {
      hasMore,
      nextCursor:
        hasMore && lastRecord
          ? `${new Date(lastRecord.createdAt).getTime()}_${lastRecord._id}`
          : null,
    },
  });
});
