
"use client";

import type { PostType } from "@/types/post";
import { useCallback } from "react";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { getFeedKey } from "@/backend/lib/swr/feed-key";
interface FeedPage {
  posts?: (PostType | null)[];
  nextCursor?: string | null;
  hasMore?: boolean;
  success?: boolean;
}

interface CollectionPage {
  items?: (PostType | null)[];
  nextCursor?: string | null;
  hasMore?: boolean;
  success?: boolean;
}

export function usePostCache(userId: string) {
  const { mutate } = useSWRConfig();

  // --------------------------------
  // UPDATE A POST IN ALL FEED PAGES
  // --------------------------------

  const updateFeedPost = useCallback(
  (post: PostType) => {
    if (!post?._id) return;

    const feedCacheKey = unstable_serialize(getFeedKey);

    void mutate(
      feedCacheKey,
      (pages: FeedPage[] | undefined) => {
        if (!pages?.length) return pages;

        return pages.map((page) => ({
          ...page,
          posts: (page.posts ?? []).map((item) =>
            item?._id === post._id
              ? { ...item, ...post }
              : item
          ),
        }));
      },
      { revalidate: false }
    );
  },
  [mutate]
);

  // --------------------------------
  // LIKED POSTS CACHE
  // --------------------------------

  const updateLikedPosts = useCallback(
  (post: PostType, isLiked: boolean) => {
    if (!userId || !post?._id) return;

    const key = unstable_serialize(
      () => [`profile-liked-${userId}`, null] as const
    );

    void mutate(
      key,
      (pages: CollectionPage[] | undefined) => {
        if (!pages?.length) return pages;

        // Remove only the interacted post from all pages.
        const filteredPages = pages.map((page) => ({
          ...page,
          items: (page.items ?? []).filter(
            (item): item is PostType =>
              Boolean(item) && item?._id !== post._id
          ),
        }));

        // If unliked, it should no longer exist in this collection.
        if (!isLiked) return filteredPages;

        // If liked, insert the updated post at the beginning.
        return filteredPages.map((page, index) =>
          index === 0
            ? {
                ...page,
                items: [
                  {
                    ...post,
                    isLiked: true,
                  },
                  ...(page.items ?? []),
                ],
              }
            : page
        );
      },
      { revalidate: false }
    );
  },
  [mutate, userId]
);

  // --------------------------------
  // SAVED POSTS CACHE
  // --------------------------------

  const updateSavedPosts = useCallback(
  (post: PostType, isSaved: boolean) => {
    if (!userId || !post?._id) return;

    const key = unstable_serialize(
      () => [`profile-saved-${userId}`, null] as const
    );

    void mutate(
      key,
      (pages: CollectionPage[] | undefined) => {
        if (!pages?.length) return pages;

        // Remove only the interacted post from all pages.
        const filteredPages = pages.map((page) => ({
          ...page,
          items: (page.items ?? []).filter(
            (item): item is PostType =>
              Boolean(item) && item?._id !== post._id
          ),
        }));

        // If unsaved, remove it from the collection.
        if (!isSaved) return filteredPages;

        // If saved, insert it at the beginning.
        return filteredPages.map((page, index) =>
          index === 0
            ? {
                ...page,
                items: [
                  {
                    ...post,
                    isSaved: true,
                  },
                  ...(page.items ?? []),
                ],
              }
            : page
        );
      },
      { revalidate: false }
    );
  },
  [mutate, userId]
);

  // --------------------------------
  // PUBLIC CACHE OPERATIONS
  // --------------------------------

  const updatePost = useCallback(
    (post: PostType) => {
      updateFeedPost(post);
    },
    [updateFeedPost]
  );

  const updateLikeCaches = useCallback(
    (post: PostType, isLiked: boolean) => {
      updateFeedPost({ ...post, isLiked });
      updateLikedPosts(post, isLiked);
    },
    [updateFeedPost, updateLikedPosts]
  );

  const updateSaveCaches = useCallback(
    (post: PostType, isSaved: boolean) => {
      updateFeedPost({ ...post, isSaved });
      updateSavedPosts(post, isSaved);
    },
    [updateFeedPost, updateSavedPosts]
  );

  return {
    updatePost,
    updateFeedPost,
    updateLikedPosts,
    updateSavedPosts,
    updateLikeCaches,
    updateSaveCaches,
  };
}
