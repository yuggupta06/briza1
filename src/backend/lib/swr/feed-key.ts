import type { PostType } from "@/types/post";

export type FeedResponse = {
  success: boolean;
  posts: PostType[];
  nextCursor: string | null;
  hasMore: boolean;
  error?: string;
};

export const getFeedKey = (
  pageIndex: number,
  previousPageData: FeedResponse | null
) => {
  if (
    previousPageData &&
    (!previousPageData.hasMore || !previousPageData.nextCursor)
  ) {
    return null;
  }

  if (pageIndex === 0) {
    return "/api/feed";
  }

  return `/api/feed?cursor=${encodeURIComponent(
    previousPageData!.nextCursor!
  )}`;
};