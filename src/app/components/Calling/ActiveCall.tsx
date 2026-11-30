
"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import axios from "axios";

import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Wifi,
  AlertCircle,
  RefreshCw
} from "lucide-react";

import { usePeerConnection } from "@/app/hooks/calling/usePeerConnection";

import {
  useCallSignaling,
  type CallSignalEvent,
} from "@/app/hooks/calling/useCallSignaling";

import type { CallRecord } from "@/types/calling";

type SubscribeHandler = (
  eventName: "call-signal",
  handler: (event: CallSignalEvent) => void
) => () => void;

interface ActiveCallProps {
  call: CallRecord;
  currentUserId: string;
  subscribe: SubscribeHandler;
  onCallEnded: () => void;
}

export default function ActiveCall({
  call,
  currentUserId,
  subscribe,
  onCallEnded,
}: ActiveCallProps) {
  const isCaller = call.callerId === currentUserId;

  const remoteUserId = isCaller
    ? call.receiverId
    : call.callerId;

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const mediaStartedRef = useRef(false);
  const offerStartedRef = useRef(false);
  const endingRef = useRef(false);
  const pageHideSentRef = useRef(false);

  const [isMicEnabled, setIsMicEnabled] = useState(true);
  const [isCameraEnabled, setIsCameraEnabled] = useState(true);
  const [isEnding, setIsEnding] = useState(false);

  const [callError, setCallError] = useState<string | null>(null);

  const {
    peerConnection,
    startLocalMedia,
    localStream,
    remoteStream,
    connectionState,
    iceConnectionState,
    mediaError,
    closePeerConnection,
    toggleMicrophone,
    toggleCamera,
    switchCamera,
    isSwitchingCamera,
  } = usePeerConnection({
    callType: call.callType,
  });

  const {
    startCall,
    signalingError,
  } = useCallSignaling({
    callId: call._id,
    currentUserId,
    remoteUserId,
    isCaller,
    peerConnection,
    subscribe,
    enabled: call.status === "accepted",
  });

  // --------------------------------------------------
  // 1. Initialize local media
  // --------------------------------------------------

  useEffect(() => {
    if (call.status !== "accepted") return;
    if (mediaStartedRef.current) return;

    mediaStartedRef.current = true;

    const initializeMedia = async () => {
      try {
        await startLocalMedia();
      } catch (error) {
        mediaStartedRef.current = false;

        setCallError(
          error instanceof Error
            ? error.message
            : "Unable to access your microphone or camera."
        );
      }
    };

    void initializeMedia();
  }, [call.status, startLocalMedia]);

  // --------------------------------------------------
  // 2. Caller creates WebRTC offer
  // --------------------------------------------------

  useEffect(() => {
    if (call.status !== "accepted") return;
    if (!isCaller) return;
    if (!peerConnection || !localStream) return;
    if (offerStartedRef.current) return;

    offerStartedRef.current = true;

    const createOffer = async () => {
      try {
        await startCall();
      } catch (error) {
        offerStartedRef.current = false;

        setCallError(
          error instanceof Error
            ? error.message
            : "Unable to establish call signaling."
        );
      }
    };

    void createOffer();
  }, [
    call.status,
    isCaller,
    peerConnection,
    localStream,
    startCall,
  ]);

  // --------------------------------------------------
  // 3. Attach local video
  // --------------------------------------------------

  useEffect(() => {
    const video = localVideoRef.current;

    if (!video) return;

    video.srcObject = localStream;

    if (localStream) {
      void video.play().catch(() => { });
    }

    return () => {
      video.srcObject = null;
    };
  }, [localStream]);

  // --------------------------------------------------
  // 4. Attach remote video
  // --------------------------------------------------

  useEffect(() => {
    const video = remoteVideoRef.current;

    if (!video) return;

    video.srcObject = remoteStream;

    if (remoteStream) {
      void video.play().catch(() => { });
    }

    return () => {
      video.srcObject = null;
    };
  }, [remoteStream]);

  // --------------------------------------------------
  // 5. Handle refresh, tab close and page navigation
  // --------------------------------------------------

  useEffect(() => {
    if (call.status !== "accepted") return;

    const handlePageHide = () => {
      if (pageHideSentRef.current) return;

      pageHideSentRef.current = true;

      const url = `/api/calls/${call._id}/action`;

      const payload = new Blob(
        [JSON.stringify({ action: "end" })],
        { type: "application/json" }
      );

      // sendBeacon is designed for requests that must survive
      // page navigation or browser unload.
      const sent = navigator.sendBeacon(url, payload);

      // Fallback if the browser refuses to queue the beacon.
      if (!sent) {
        void fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          keepalive: true,
          body: JSON.stringify({ action: "end" }),
        }).catch(() => { });
      }

      // Release local media resources immediately.
      closePeerConnection();
    };

    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [call._id, call.status, closePeerConnection]);

  // --------------------------------------------------
  // 6. End call manually
  // --------------------------------------------------

  const handleEndCall = useCallback(async () => {
    if (endingRef.current) return;

    endingRef.current = true;
    setIsEnding(true);
    setCallError(null);

    try {
      await axios.post(
        `/api/calls/${call._id}/action`,
        { action: "end" },
        { withCredentials: true }
      );

      closePeerConnection();
      onCallEnded();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message
        : null;

      setCallError(
        typeof message === "string"
          ? message
          : "Unable to end the call. Please try again."
      );

      endingRef.current = false;
      setIsEnding(false);
    }
  }, [
    call._id,
    closePeerConnection,
    onCallEnded,
  ]);

  // --------------------------------------------------
  // 7. Microphone toggle
  // --------------------------------------------------

  const handleMicrophoneToggle = () => {
    const enabled = toggleMicrophone();

    setIsMicEnabled(enabled);
  };

  // --------------------------------------------------
  // 8. Camera toggle
  // --------------------------------------------------

  const handleCameraToggle = () => {
    const enabled = toggleCamera();

    setIsCameraEnabled(enabled);
  };

  // --------------------------------------------------
  // 9. Connection state
  // --------------------------------------------------

  const hasRemoteVideo =
    remoteStream?.getVideoTracks().some(
      (track) => track.readyState === "live"
    ) ?? false;

  const isConnected = connectionState === "connected";

  const connectionLabel =
    connectionState === "connected"
      ? "Connected"
      : connectionState === "connecting"
        ? "Connecting..."
        : connectionState === "disconnected"
          ? "Reconnecting..."
          : connectionState === "failed"
            ? "Connection failed"
            : "Waiting for connection";

  const error = mediaError || signalingError || callError;

  // Camera Switch handler
  const handleCameraSwitch = async () => {
    try {
      setCallError(null);
      await switchCamera();
    } catch (error) {
      setCallError(
        error instanceof Error
          ? error.message
          : "Unable to switch cameras."
      );
    }
  };
  // --------------------------------------------------
  // 10. UI
  // --------------------------------------------------

  return (
    <div className="fixed inset-0 z-100 flex h-dvh w-full flex-col overflow-hidden bg-neutral-950 text-white">

      {/* Main remote participant area */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-neutral-900">

        {/* Remote video */}
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          aria-label="Remote participant video"
          className={
            call.callType === "video" && hasRemoteVideo
              ? "absolute inset-0 h-full w-full object-contain sm:object-cover"
              : "pointer-events-none absolute h-px w-px opacity-0"
          }
        />

        {/* Audio call or waiting screen */}
        {(!hasRemoteVideo || call.callType === "audio") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-4">

            <div className="flex h-24 w-24 items-center justify-center rounded-full border border-white/10 bg-neutral-800 sm:h-32 sm:w-32">
              {call.callType === "video" ? (
                <Video className="h-10 w-10 text-neutral-300 sm:h-12 sm:w-12" />
              ) : (
                <Mic className="h-10 w-10 text-neutral-300 sm:h-12 sm:w-12" />
              )}
            </div>

            <div className="text-center">
              <p className="text-lg font-semibold sm:text-xl">
                {call.callType === "audio"
                  ? "Audio call"
                  : "Waiting for video..."}
              </p>

              <p className="mt-2 text-sm text-neutral-400">
                {connectionLabel}
              </p>
            </div>
          </div>
        )}

        {/* Local camera preview */}
        {call.callType === "video" && (
          <div className="absolute right-3 top-16 z-10 h-32 w-24 overflow-hidden rounded-xl border border-white/20 bg-neutral-800 shadow-lg sm:right-6 sm:top-20 sm:h-52 sm:w-40">

            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              aria-label="Your camera preview"
              className="h-full w-full object-cover"
            />

            {!localStream && (
              <div className="absolute inset-0 flex items-center justify-center">
                <VideoOff className="h-6 w-6 text-neutral-400" />
              </div>
            )}

            {!isCameraEnabled && localStream && (
              <div className="absolute inset-0 flex items-center justify-center bg-neutral-900">
                <VideoOff className="h-7 w-7 text-neutral-400" />
              </div>
            )}
          </div>
        )}

        {/* Connection indicator */}
        <div className="absolute left-3 top-4 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-black/50 px-3 py-2 text-xs backdrop-blur-md sm:left-6 sm:top-6">

          <Wifi
            size={14}
            className={
              isConnected
                ? "text-green-400"
                : connectionState === "failed"
                  ? "text-red-400"
                  : "text-yellow-400"
            }
          />

          <span>{connectionLabel}</span>
        </div>

        {/* Call type */}
        <div className="absolute bottom-4 left-4 rounded-full bg-black/40 px-3 py-1.5 text-xs text-neutral-300 backdrop-blur-md sm:bottom-6 sm:left-6">
          {call.callType === "video"
            ? "Video call"
            : "Audio call"}
        </div>
      </div>

      {/* Error message */}
      {error && (
        <div className="flex shrink-0 items-center justify-center gap-2 bg-red-950 px-3 py-3 text-center text-xs text-red-200 sm:text-sm">
          <AlertCircle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Bottom controls */}
      <div className="flex shrink-0 flex-col items-center gap-4 border-t border-white/10 bg-neutral-950 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 sm:gap-5 sm:py-8">

        <div className="flex flex-col items-center gap-1">
          <p className="text-xs text-neutral-400 sm:text-sm">
            {isConnected
              ? "Call connected"
              : connectionLabel}
          </p>

          {iceConnectionState === "failed" && (
            <p className="text-xs text-red-400">
              Network connection could not be established.
            </p>
          )}
        </div>

        <div className="flex items-center justify-center gap-4 sm:gap-8">

          {/* Microphone */}
          <button
            type="button"
            onClick={handleMicrophoneToggle}
            disabled={!localStream || isEnding}
            aria-label={
              isMicEnabled
                ? "Mute microphone"
                : "Unmute microphone"
            }
            className={`flex h-14 w-14 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:h-16 sm:w-16 cursor-pointer ${isMicEnabled
                ? "bg-neutral-800 hover:bg-neutral-700"
                : "bg-white text-neutral-950 hover:bg-neutral-200"
              }`}
          >
            {isMicEnabled ? (
              <Mic size={22} />
            ) : (
              <MicOff size={22} />
            )}
          </button>

          {/* Camera */}
          {call.callType === "video" && (
            <button
              type="button"
              onClick={handleCameraToggle}
              disabled={!localStream || isEnding}
              aria-label={
                isCameraEnabled
                  ? "Turn camera off"
                  : "Turn camera on"
              }
              className={`flex h-14 w-14 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:h-16 sm:w-16 ${isCameraEnabled
                  ? "bg-neutral-800 hover:bg-neutral-700"
                  : "bg-white text-neutral-950 hover:bg-neutral-200"
                }`}
            >
              {isCameraEnabled ? (
                <Video size={22} />
              ) : (
                <VideoOff size={22} />
              )}
            </button>
          )}
          {call.callType === "video" && (
            <button
              type="button"
              onClick={() => void handleCameraSwitch()}
              disabled={!localStream || isEnding || isSwitchingCamera}
              aria-label="Switch camera"
              title="Switch camera"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-neutral-800 transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40 sm:h-16 sm:w-16 cursor-pointer"
            >
              <RefreshCw
                size={22}
                className={isSwitchingCamera ? "animate-spin" : ""}
              />
            </button>
          )}

          {/* End call */}
          <button
            type="button"
            onClick={() => void handleEndCall()}
            disabled={isEnding}
            aria-label="End call"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 sm:h-16 sm:w-16 cursor-pointer"
          >
            <PhoneOff size={23} />
          </button>
        </div>
      </div>
    </div>
  );
}
