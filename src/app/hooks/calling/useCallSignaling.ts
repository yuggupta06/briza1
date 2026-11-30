"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import axios from "axios";

export type CallSignalType =
  | "offer"
  | "answer"
  | "ice-candidate";

export interface CallSignalEvent {
  callId: string;
  senderId: string;
  targetId: string;
  signalType: CallSignalType;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  sentAt: string;
}

type SubscribeHandler = (
  eventName: "call-signal",
  handler: (event: CallSignalEvent) => void
) => () => void;

interface UseCallSignalingOptions {
  callId: string;
  currentUserId: string;
  remoteUserId: string;
  isCaller: boolean;
  peerConnection: RTCPeerConnection | null;
  subscribe: SubscribeHandler;
  enabled?: boolean;
}

export function useCallSignaling({
  callId,
  currentUserId,
  remoteUserId,
  isCaller,
  peerConnection,
  subscribe,
  enabled = true,
}: UseCallSignalingOptions) {
  const [signalingError, setSignalingError] =
    useState<string | null>(null);

  // True means the local callback has been registered.
  // It does NOT mean Pusher has confirmed its subscription.
  const [isListening, setIsListening] = useState(false);

  const pendingCandidatesRef =
    useRef<RTCIceCandidateInit[]>([]);

  const isProcessingOfferRef = useRef(false);
  const offerStartedRef = useRef(false);
  const processedOfferSdpRef = useRef<string | null>(null);

  // All incoming signaling events are processed sequentially.
  const signalQueueRef = useRef<Promise<void>>(
    Promise.resolve()
  );

  const sendSignal = useCallback(
    async (
      signalType: CallSignalType,
      payload: {
        description?: RTCSessionDescriptionInit;
        candidate?: RTCIceCandidateInit;
      }
    ) => {
      await axios.post(
        `/api/calls/${callId}/signal`,
        {
          signalType,
          ...payload,
        },
        {
          withCredentials: true,
        }
      );
    },
    [callId]
  );

  const flushPendingCandidates = useCallback(
    async (pc: RTCPeerConnection) => {
      if (!pc.remoteDescription) return;

      while (pendingCandidatesRef.current.length > 0) {
        if (pc.signalingState === "closed") {
          throw new Error("The call connection was closed.");
        }

        const candidate = pendingCandidatesRef.current[0];

        await pc.addIceCandidate(
          new RTCIceCandidate(candidate)
        );

        // Remove only after successful application.
        pendingCandidatesRef.current.shift();
      }
    },
    []
  );

  // Caller creates the offer and sends it to the receiver.
  const startCall = useCallback(async () => {
    if (!enabled) {
      throw new Error("Call signaling is not enabled.");
    }

    if (!isCaller) {
      throw new Error("Only the caller can create the offer.");
    }

    if (!peerConnection) {
      throw new Error("Peer connection is not ready.");
    }

    if (peerConnection.signalingState === "closed") {
      throw new Error("The call connection was closed.");
    }

    if (!isListening) {
      throw new Error("Call signaling listener is not ready yet.");
    }

    if (offerStartedRef.current) {
      return;
    }

    try {
      setSignalingError(null);

      let offerDescription: RTCSessionDescriptionInit;

      if (peerConnection.signalingState === "stable") {
        const offer = await peerConnection.createOffer();

        await peerConnection.setLocalDescription(offer);

        if (!peerConnection.localDescription) {
          throw new Error("Unable to create local offer.");
        }

        offerDescription =
          peerConnection.localDescription.toJSON();
      } else if (
        peerConnection.signalingState === "have-local-offer" &&
        peerConnection.localDescription?.type === "offer"
      ) {
        // A previous HTTP request may have failed after the
        // local offer was already applied. Resend that offer
        // instead of creating a second offer.
        offerDescription =
          peerConnection.localDescription.toJSON();
      } else {
        throw new Error(
          "Peer connection is not ready to create or resend an offer."
        );
      }

      await sendSignal("offer", {
        description: offerDescription,
      });

      offerStartedRef.current = true;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to send call offer.";

      setSignalingError(message);

      // If the HTTP request failed after setLocalDescription,
      // the next attempt can resend the existing local offer.
      offerStartedRef.current = false;

      throw error;
    }
  }, [
    enabled,
    isCaller,
    isListening,
    peerConnection,
    sendSignal,
  ]);

  useEffect(() => {
    if (!enabled || !peerConnection) {
      setIsListening(false);
      return;
    }

    let disposed = false;

    const isConnectionUsable = () =>
      !disposed &&
      peerConnection.signalingState !== "closed";

    const handleSignal = async (event: CallSignalEvent) => {
      if (!isConnectionUsable()) return;

      // Validate the call and both participants.
      if (event.callId !== callId) return;
      if (event.targetId !== currentUserId) return;
      if (event.senderId !== remoteUserId) return;

      try {
        if (event.signalType === "offer") {
          // Only the receiver processes an offer.
          if (isCaller || !event.description) return;

          const incomingSdp = event.description.sdp ?? "";

          // A repeated offer should not cause another
          // setRemoteDescription/createAnswer cycle.
          if (
            processedOfferSdpRef.current === incomingSdp
          ) {
            // If the previous answer was created but its
            // HTTP request failed, resend the existing answer.
            if (
              peerConnection.signalingState === "stable" &&
              peerConnection.localDescription?.type === "answer"
            ) {
              await sendSignal("answer", {
                description:
                  peerConnection.localDescription.toJSON(),
              });
            }

            return;
          }

          if (isProcessingOfferRef.current) return;

          if (peerConnection.signalingState !== "stable") {
            return;
          }

          isProcessingOfferRef.current = true;

          try {
            await peerConnection.setRemoteDescription(
              new RTCSessionDescription(event.description)
            );

            processedOfferSdpRef.current = incomingSdp;

            if (!isConnectionUsable()) return;

            await flushPendingCandidates(peerConnection);

            if (!isConnectionUsable()) return;

            const answer = await peerConnection.createAnswer();

            await peerConnection.setLocalDescription(answer);

            if (!isConnectionUsable()) return;

            if (!peerConnection.localDescription) {
              throw new Error("Unable to create local answer.");
            }

            await sendSignal("answer", {
              description:
                peerConnection.localDescription.toJSON(),
            });
          } finally {
            isProcessingOfferRef.current = false;
          }

          return;
        }

        if (event.signalType === "answer") {
          // Only the caller processes an answer.
          if (!isCaller || !event.description) return;

          if (
            peerConnection.signalingState !== "have-local-offer"
          ) {
            return;
          }

          await peerConnection.setRemoteDescription(
            new RTCSessionDescription(event.description)
          );

          if (!isConnectionUsable()) return;

          await flushPendingCandidates(peerConnection);

          return;
        }

        if (event.signalType === "ice-candidate") {
          if (!event.candidate) return;

          if (!peerConnection.remoteDescription) {
            pendingCandidatesRef.current.push(event.candidate);
            return;
          }

          await peerConnection.addIceCandidate(
            new RTCIceCandidate(event.candidate)
          );
        }
      } catch (error) {
        if (!isConnectionUsable()) return;

        const message =
          error instanceof Error
            ? error.message
            : "Failed to process call signaling.";

        setSignalingError(message);
      }
    };

    const unsubscribe = subscribe(
      "call-signal",
      (event) => {
        signalQueueRef.current = signalQueueRef.current
          .then(() => handleSignal(event))
          .catch((error) => {
            if (!disposed) {
              setSignalingError(
                error instanceof Error
                  ? error.message
                  : "Call signaling failed."
              );
            }
          });
      }
    );

    // This confirms local handler registration only.
    setIsListening(true);

    return () => {
      disposed = true;

      unsubscribe();

      setIsListening(false);
      pendingCandidatesRef.current = [];
      isProcessingOfferRef.current = false;
      offerStartedRef.current = false;
      processedOfferSdpRef.current = null;

      signalQueueRef.current = Promise.resolve();
    };
  }, [
    enabled,
    callId,
    currentUserId,
    remoteUserId,
    isCaller,
    peerConnection,
    subscribe,
    sendSignal,
    flushPendingCandidates,
  ]);

  // Send locally gathered ICE candidates to the other peer.
  useEffect(() => {
    if (!enabled || !peerConnection) return;

    let disposed = false;

    const handleIceCandidate = async (
      event: RTCPeerConnectionIceEvent
    ) => {
      // A null candidate indicates gathering completion.
      // It is not an ICE candidate to send to the server.
      if (!event.candidate || disposed) return;

      if (peerConnection.signalingState === "closed") return;

      try {
        await sendSignal("ice-candidate", {
          candidate: event.candidate.toJSON(),
        });
      } catch (error) {
        if (disposed) return;

        setSignalingError(
          error instanceof Error
            ? error.message
            : "Unable to send ICE candidate."
        );
      }
    };

    peerConnection.addEventListener(
      "icecandidate",
      handleIceCandidate
    );

    return () => {
      disposed = true;

      peerConnection.removeEventListener(
        "icecandidate",
        handleIceCandidate
      );
    };
  }, [enabled, peerConnection, sendSignal]);

  const resetSignaling = useCallback(() => {
    pendingCandidatesRef.current = [];
    isProcessingOfferRef.current = false;
    offerStartedRef.current = false;
    processedOfferSdpRef.current = null;
    signalQueueRef.current = Promise.resolve();

    setSignalingError(null);
  }, []);

  return {
    startCall,
    signalingError,
    resetSignaling,
    isListening,
  };
}