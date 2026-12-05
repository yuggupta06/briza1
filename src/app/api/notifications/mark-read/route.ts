
import { NextResponse } from "next/server";

import { getAuthUser } from "@/backend/lib/auth/getAuthUser";
import { Connect } from "@/backend/lib/dbConnect";
import { withErrorHandler } from "@/backend/lib/errors/withErrorHandler";
import Notification from "@/backend/models/notification";

export const PATCH = withErrorHandler(
  async () => {
    const { userId } = await getAuthUser();

    await Connect();

    const result = await Notification.updateMany(
      {
        recipient: userId,
        read: false,
      },
      {
        $set: {
          read: true,
        },
      }
    );

    return NextResponse.json({
      success: true,
      modifiedCount: result.modifiedCount,
      message: "All notifications marked as read",
    });
  }
);
