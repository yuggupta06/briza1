
"use client";

import axios from "axios";
import { useCallback, useEffect, useRef, useState } from "react";

import type {
  CommentsResponse,
  CommentWithAuthor,
  CreateCommentResponse,
} from "@/types/comment";
import type { PostType } from "@/types/post";

import { usePostCache } from "@/app/hooks/posts/usePostCache";
import { useCurrentUser } from "../useCurrentUser";

interface LikeResponse {
  success: boolean;
  message?: string;
  isLiked: boolean;
  likesCount: number;
}

interface SaveResponse {
  success: boolean;
  message?: string;
  isSaved: boolean;
  post: PostType & {
    savedAt: string | Date | null;
  };
}

function normalizeComment(value: unknown): CommentWithAuthor {
  const comment = value as Record<string, unknown>;
  const author = comment.author as Record<string, unknown> | undefined;
  const replyToUser = comment.replyToUser as
    | Record<string, unknown>
    | null
    | undefined;

  return {
    _id: String(comment._id ?? ""),
    post: String(comment.post ?? ""),
    text: String(comment.text ?? ""),
    createdAt: String(comment.createdAt ?? ""),
    updatedAt: String(comment.updatedAt ?? ""),
    parentCommentId: comment.parentCommentId
      ? String(comment.parentCommentId)
      : null,
    replyToCommentId: comment.replyToCommentId
      ? String(comment.replyToCommentId)
      : null,
    replyToUserId: comment.replyToUserId
      ? String(
          typeof comment.replyToUserId === "object"
            ? (comment.replyToUserId as Record<string, unknown>)._id ?? ""
            : comment.replyToUserId
        )
      : null,
    repliesCount: Number(comment.repliesCount ?? 0),
    author: {
      _id: String(author?._id ?? ""),
      username: String(author?.username ?? "user"),
      imageUrl: String(author?.imageUrl ?? ""),
    },
    replyToUser:
      replyToUser && replyToUser._id
        ? {
            _id: String(replyToUser._id),
            username: String(replyToUser.username ?? "user"),
          }
        : null,
  };
}

interface UsePostInteractionsOptions {
  post: PostType | null;
  onCountsChange?: (
    postId: string,
    counts: {
      isLiked: boolean;
      likesCount: number;
      commentsCount: number;
    }
  ) => void;
}

export function usePostInteractions({
  post,
  onCountsChange,
}: UsePostInteractionsOptions) {
  // SWR is the source of truth for like and save state.
  const liked = post?.isLiked ?? false;
  const likeCount = post?.likesCount ?? 0;
  const saved = post?.isSaved ?? false;

  // Comment count remains locally managed.
  const [commentCount, setCommentCount] = useState(
    post?.commentsCount ?? 0
  );

  const [isLiking, setIsLiking] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [likeError, setLikeError] = useState("");
  const [saveError, setSaveError] = useState("");

  const { currentUser } = useCurrentUser();

  const { updateLikeCaches, updateSaveCaches } = usePostCache(
    currentUser?._id ?? ""
  );

  // Comments state.
  const [comments, setComments] = useState<CommentWithAuthor[]>([]);
  const commentsRef = useRef<CommentWithAuthor[]>([]);

  const commentIdsRef = useRef<Set<string>>(new Set());
  const countedCommentIdsRef = useRef<Set<string>>(new Set());

  const [commentText, setCommentText] = useState("");
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);

  const [hasMoreComments, setHasMoreComments] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const [commentsError, setCommentsError] = useState("");
  const [submitError, setSubmitError] = useState("");

  // Refs: keep these because they prevent duplicate requests.
  const postRef = useRef(post);
  postRef.current = post;

  const likingRef = useRef(false);
  const savingRef = useRef(false);
  const fetchingRef = useRef(false);
  const submittingRef = useRef(false);

  const commentCountRef = useRef(post?.commentsCount ?? 0);

  const publishCounts = useCallback(
    (
      nextLiked: boolean,
      nextLikes: number,
      nextComments: number,
      id = postRef.current?._id
    ) => {
      if (!id) return;

      onCountsChange?.(id, {
        isLiked: nextLiked,
        likesCount: nextLikes,
        commentsCount: nextComments,
      });
    },
    [onCountsChange]
  );

  // Keep comments ref synchronized.
  useEffect(() => {
    commentsRef.current = comments;
  }, [comments]);

  // Reset comment-related state when switching posts.
  useEffect(() => {
    commentCountRef.current = post?.commentsCount ?? 0;
    setCommentCount(commentCountRef.current);

    setComments([]);
    commentsRef.current = [];

    commentIdsRef.current.clear();
    countedCommentIdsRef.current.clear();

    setCommentText("");
    setCommentsLoading(false);
    setIsLoadingMore(false);
    setCommentsError("");
    setLikeError("");
    setSaveError("");
    setSubmitError("");
    setHasMoreComments(false);
    setNextCursor(null);

    fetchingRef.current = false;

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?._id]);

  // Synchronize comment count when parent provides an update.
  useEffect(() => {
    commentCountRef.current = post?.commentsCount ?? 0;
    setCommentCount(commentCountRef.current);
  }, [post?.commentsCount]);

  // --------------------------------
  // FETCH COMMENTS
  // --------------------------------

  const fetchComments = useCallback(
    async (cursor: string | null = null) => {
      const id = postRef.current?._id;

      if (!id || fetchingRef.current) return;

      fetchingRef.current = true;
      setCommentsError("");

      if (cursor) {
        setIsLoadingMore(true);
      } else if (commentsRef.current.length === 0) {
        setCommentsLoading(true);
      }

      try {
        const { data } = await axios.post<CommentsResponse>(
          "/api/comments/fetch-comments",
          { postId: id, cursor }
        );

        if (!data.success) {
          throw new Error(data.message || "Failed to fetch comments.");
        }

        if (postRef.current?._id !== id) return;

        const fetched = data.comments.map(normalizeComment);

        for (const comment of fetched) {
          if (comment._id) {
            commentIdsRef.current.add(comment._id);
            countedCommentIdsRef.current.add(comment._id);
          }
        }

        setComments((previous) => {
          const existingIds = new Set(previous.map((item) => item._id));

          const uniqueFetched = fetched.filter(
            (item) => !existingIds.has(item._id)
          );

          const merged = cursor
            ? [...previous, ...uniqueFetched]
            : [
                ...previous.filter(
                  (item) =>
                    !fetched.some((fresh) => fresh._id === item._id)
                ),
                ...fetched,
              ];

          commentsRef.current = merged;
          return merged;
        });

        setHasMoreComments(data.hasMore);
        setNextCursor(data.nextCursor);
      } catch (error) {
        if (postRef.current?._id === id) {
          console.error("Error fetching comments:", error);
          setCommentsError("Couldn't load comments. Please try again.");
        }
      } finally {
        fetchingRef.current = false;

        if (postRef.current?._id === id) {
          setCommentsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    []
  );

  // --------------------------------
  // NEW COMMENT
  // --------------------------------

  const handleNewComment = useCallback(
    (value: unknown) => {
      const comment = normalizeComment(value);
      const id = postRef.current?._id;

      if (
        !id ||
        !comment._id ||
        (comment.post && comment.post !== id)
      ) {
        return;
      }

      if (!commentIdsRef.current.has(comment._id)) {
        commentIdsRef.current.add(comment._id);

        setComments((previous) => {
          if (previous.some((item) => item._id === comment._id)) {
            return previous;
          }

          const next = [comment, ...previous];
          commentsRef.current = next;
          return next;
        });
      }

      if (countedCommentIdsRef.current.has(comment._id)) return;

      countedCommentIdsRef.current.add(comment._id);

      const nextCount = commentCountRef.current + 1;

      commentCountRef.current = nextCount;
      setCommentCount(nextCount);

      publishCounts(
        postRef.current?.isLiked ?? false,
        postRef.current?.likesCount ?? 0,
        nextCount,
        id
      );
    },
    [publishCounts]
  );

  const loadMoreComments = useCallback(async () => {
    if (!nextCursor || !hasMoreComments || fetchingRef.current) {
      return;
    }

    await fetchComments(nextCursor);
  }, [fetchComments, hasMoreComments, nextCursor]);

  // --------------------------------
  // SUBMIT COMMENT
  // --------------------------------

  const submitComment = useCallback(
    async (textOverride?: string): Promise<boolean> => {
      const id = postRef.current?._id;
      const text = (textOverride ?? commentText).trim();

      if (!id || !text || submittingRef.current) return false;

      if (text.length > 500) {
        setSubmitError("Comments cannot exceed 500 characters.");
        return false;
      }

      submittingRef.current = true;
      setIsSubmittingComment(true);
      setSubmitError("");

      try {
        const { data } = await axios.post<CreateCommentResponse>(
          "/api/comments/set-comments",
          { postId: id, text }
        );

        if (!data.success || !data.comment) {
          throw new Error(data.message || "Failed to create comment.");
        }

        if (postRef.current?._id !== id) return false;

        handleNewComment(data.comment);
        setCommentText("");

        return true;
      } catch (error) {
        console.error("Error creating comment:", error);

        setSubmitError(
          axios.isAxiosError(error)
            ? error.response?.data?.message ||
                "Couldn't post your comment."
            : "Couldn't post your comment. Please try again."
        );

        return false;
      } finally {
        submittingRef.current = false;
        setIsSubmittingComment(false);
      }
    },
    [commentText, handleNewComment]
  );

  // --------------------------------
  // LIKE / UNLIKE
  // --------------------------------

  const handleLike = useCallback(async () => {
    const currentPost = postRef.current;
    const id = currentPost?._id;

    if (!currentPost || !id || likingRef.current) return;

    likingRef.current = true;
    setIsLiking(true);
    setLikeError("");

    const previousLiked = currentPost.isLiked ?? false;
    const previousCount = currentPost.likesCount ?? 0;
    const nextLiked = !previousLiked;

    const nextCount = Math.max(
      0,
      previousCount + (nextLiked ? 1 : -1)
    );

    const previousPost: PostType = {
      ...currentPost,
      isLiked: previousLiked,
      likesCount: previousCount,
    };

    const optimisticPost: PostType = {
      ...currentPost,
      isLiked: nextLiked,
      likesCount: nextCount,
    };

    // Immediately update feed + liked-post collection.
    updateLikeCaches(optimisticPost, nextLiked);

    publishCounts(
      nextLiked,
      nextCount,
      commentCountRef.current,
      id
    );

    try {
      const { data } = await axios.post<LikeResponse>(
        "/api/posts/liked/set-likes",
        { postId: id, liked: nextLiked }
      );

      if (
        !data.success ||
        typeof data.isLiked !== "boolean" ||
        typeof data.likesCount !== "number"
      ) {
        throw new Error(data.message || "Invalid like response.");
      }

      const updatedPost: PostType = {
        ...optimisticPost,
        isLiked: data.isLiked,
        likesCount: data.likesCount,
      };

      // Reconcile with authoritative server values.
      updateLikeCaches(updatedPost, data.isLiked);

      if (postRef.current?._id === id) {
        publishCounts(
          data.isLiked,
          data.likesCount,
          commentCountRef.current,
          id
        );
      }
    } catch (error) {
      console.error("Error updating like:", error);

      // Roll back both caches.
      updateLikeCaches(previousPost, previousLiked);

      if (postRef.current?._id === id) {
        publishCounts(
          previousLiked,
          previousCount,
          commentCountRef.current,
          id
        );

        setLikeError(
          axios.isAxiosError(error)
            ? error.response?.data?.message ||
                "Couldn't update your like. Please try again."
            : error instanceof Error
              ? error.message
              : "Couldn't update your like. Please try again."
        );
      }
    } finally {
      likingRef.current = false;
      setIsLiking(false);
    }
  }, [publishCounts, updateLikeCaches]);

  // --------------------------------
  // SAVE / UNSAVE
  // --------------------------------

  const handleSave = useCallback(async () => {
    const currentPost = postRef.current;
    const id = currentPost?._id;

    if (!currentPost || !id || savingRef.current) return;

    savingRef.current = true;
    setIsSaving(true);
    setSaveError("");

    const previousSaved = currentPost.isSaved ?? false;
    const nextSaved = !previousSaved;

    const previousPost: PostType = {
      ...currentPost,
      isSaved: previousSaved,
    };

    const optimisticPost: PostType = {
      ...currentPost,
      isSaved: nextSaved,

    };

    // Immediately update feed + saved-post collection.
    updateSaveCaches(optimisticPost, nextSaved);

    try {
      const { data } = await axios.post<SaveResponse>(
        "/api/posts/saved/toggle",
        { postId: id }
      );

      if (
        !data.success ||
        typeof data.isSaved !== "boolean" ||
        !data.post
      ) {
        throw new Error(data.message || "Invalid save response.");
      }

      // Reconcile with server post and savedAt.
      updateSaveCaches(data.post, data.isSaved);
    } catch (error) {
      console.error("Error updating saved post:", error);

      // Roll back both caches.
      updateSaveCaches(previousPost, previousSaved);

      if (postRef.current?._id === id) {
        setSaveError(
          axios.isAxiosError(error)
            ? error.response?.data?.message ||
                "Couldn't update your saved posts. Please try again."
            : error instanceof Error
              ? error.message
              : "Couldn't update your saved posts. Please try again."
        );
      }
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }, [updateSaveCaches]);

  // --------------------------------
  // DELETE COMMENT
  // --------------------------------

  const handleCommentDeleted = useCallback(
    (commentId: string, isReply: boolean) => {
      if (isReply) return;

      setComments((previous) => {
        const exists = previous.some(
          (comment) => comment._id === commentId
        );

        if (!exists) return previous;

        const nextCount = Math.max(0, commentCountRef.current - 1);

        commentCountRef.current = nextCount;
        setCommentCount(nextCount);

        publishCounts(
          postRef.current?.isLiked ?? false,
          postRef.current?.likesCount ?? 0,
          nextCount
        );

        const next = previous.filter(
          (comment) => comment._id !== commentId
        );

        commentsRef.current = next;
        return next;
      });
    },
    [publishCounts]
  );

  return {
    liked,
    likeCount,
    commentCount,

    saved,
    isSaving,
    saveError,

    comments,
    commentText,
    commentsLoading,
    isLoadingMore,
    isSubmittingComment,
    isLiking,
    hasMoreComments,
    commentsError,
    likeError,
    submitError,

    setCommentText,
    setSubmitError,
    fetchComments,
    handleNewComment,
    loadMoreComments,
    submitComment,
    handleLike,
    handleSave,
    handleCommentDeleted,
  };
}
