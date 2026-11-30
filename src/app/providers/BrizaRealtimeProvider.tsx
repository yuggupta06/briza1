"use client";

import type { ReactNode } from "react";

import { useCurrentUser } from "@/app/hooks/useCurrentUser";
import { RealtimeProvider } from "./RealtimeProvider";
import { CallProvider } from "./CallProvider";

export function BrizaRealtimeProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { currentUser } = useCurrentUser();

  const userId = currentUser?._id ?? null;

  return (
    <RealtimeProvider userId={userId}>
      <CallProvider userId={userId}>
        {children}
      </CallProvider>
    </RealtimeProvider>
  );
}