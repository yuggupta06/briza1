"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

interface UsePeerConnectionOptions {
  callType: "audio" | "video";
  iceServers?: RTCIceServer[];
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  {
    urls: "stun:stun.l.google.com:19302",
  },
];

export function usePeerConnection({
  callType,
  iceServers = DEFAULT_ICE_SERVERS,
}: UsePeerConnectionOptions) {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const mediaPromiseRef = useRef<Promise<MediaStream> | null>(null);

  const [peerConnection, setPeerConnection] =
    useState<RTCPeerConnection | null>(null);

  const [localStream, setLocalStream] =
    useState<MediaStream | null>(null);

  const [remoteStream, setRemoteStream] =
    useState<MediaStream | null>(null);

  const [connectionState, setConnectionState] =
    useState<RTCPeerConnectionState>("new");

  const [iceConnectionState, setIceConnectionState] =
    useState<RTCIceConnectionState>("new");

  const [mediaError, setMediaError] =
    useState<string | null>(null);

  const createPeerConnection = useCallback(() => {
    if (peerConnectionRef.current) {
      return peerConnectionRef.current;
    }

    const pc = new RTCPeerConnection({
      iceServers,
    });

    pc.ontrack = (event) => {
      const incomingStream = event.streams[0];

      if (incomingStream) {
        setRemoteStream(incomingStream);
        return;
      }

      setRemoteStream((previousStream) => {
        const stream = previousStream ?? new MediaStream();

        const alreadyAdded = stream
          .getTracks()
          .some((track) => track.id === event.track.id);

        if (!alreadyAdded) {
          stream.addTrack(event.track);
        }

        return stream;
      });
    };

    pc.onconnectionstatechange = () => {
      setConnectionState(pc.connectionState);
    };

    pc.oniceconnectionstatechange = () => {
      setIceConnectionState(pc.iceConnectionState);
    };

    peerConnectionRef.current = pc;

    setPeerConnection(pc);
    setConnectionState(pc.connectionState);
    setIceConnectionState(pc.iceConnectionState);

    return pc;
  }, [iceServers]);

  const startLocalMedia = useCallback(async (): Promise<MediaStream> => {
    if (localStreamRef.current) {
      return localStreamRef.current;
    }

    if (mediaPromiseRef.current) {
      return mediaPromiseRef.current;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      const error = new Error(
        "Your browser does not support microphone or camera access."
      );

      setMediaError(error.message);
      throw error;
    }

    const mediaPromise = (async () => {
      let stream: MediaStream | null = null;

      try {
        setMediaError(null);

        const pc = createPeerConnection();

        stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === "video",
        });

        // The call may have ended while the browser was
        // waiting for the user's media permission.
        if (
          peerConnectionRef.current !== pc ||
          pc.signalingState === "closed"
        ) {
          stream.getTracks().forEach((track) => track.stop());

          throw new Error("The call connection was closed.");
        }

        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream!);
        });

        localStreamRef.current = stream;
        setLocalStream(stream);

        return stream;
      } catch (error) {
        if (stream && localStreamRef.current !== stream) {
          stream.getTracks().forEach((track) => track.stop());
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to access your microphone or camera.";

        setMediaError(message);

        throw error;
      }
    })();

    mediaPromiseRef.current = mediaPromise;

    try {
      return await mediaPromise;
    } finally {
      // Do not clear a newer request if this request
      // was invalidated and another one has started.
      if (mediaPromiseRef.current === mediaPromise) {
        mediaPromiseRef.current = null;
      }
    }
  }, [callType, createPeerConnection]);

  const closePeerConnection = useCallback(() => {
    const pc = peerConnectionRef.current;
    const stream = localStreamRef.current;

    // Clear refs before closing so pending async work
    // can identify that this connection is no longer active.
    peerConnectionRef.current = null;
    localStreamRef.current = null;
    mediaPromiseRef.current = null;

    if (pc) {
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.onicegatheringstatechange = null;
      pc.onnegotiationneeded = null;
      pc.ondatachannel = null;

      pc.getSenders().forEach((sender) => {
        sender.track?.stop();
      });

      pc.close();
    }

    stream?.getTracks().forEach((track) => {
      track.stop();
    });

    setPeerConnection(null);
    setLocalStream(null);
    setRemoteStream(null);
    setConnectionState("closed");
    setIceConnectionState("closed");
    setMediaError(null);
  }, []);

  const toggleMicrophone = useCallback((): boolean => {
    const stream = localStreamRef.current;

    if (!stream) return false;

    const tracks = stream.getAudioTracks();

    if (tracks.length === 0) return false;

    const shouldEnable = !tracks[0].enabled;

    tracks.forEach((track) => {
      track.enabled = shouldEnable;
    });

    return shouldEnable;
  }, []);

  const toggleCamera = useCallback((): boolean => {
    const stream = localStreamRef.current;

    if (!stream) return false;

    const tracks = stream.getVideoTracks();

    if (tracks.length === 0) return false;

    const shouldEnable = !tracks[0].enabled;

    tracks.forEach((track) => {
      track.enabled = shouldEnable;
    });

    return shouldEnable;
  }, []);

  useEffect(() => {
    return () => {
      const pc = peerConnectionRef.current;
      const stream = localStreamRef.current;

      peerConnectionRef.current = null;
      localStreamRef.current = null;
      mediaPromiseRef.current = null;

      if (pc) {
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.onicegatheringstatechange = null;
        pc.onnegotiationneeded = null;
        pc.ondatachannel = null;

        pc.getSenders().forEach((sender) => {
          sender.track?.stop();
        });

        pc.close();
      }

      stream?.getTracks().forEach((track) => {
        track.stop();
      });
    };
  }, []);

  return {
    peerConnection,
    peerConnectionRef,

    localStream,
    remoteStream,

    connectionState,
    iceConnectionState,

    mediaError,

    createPeerConnection,
    startLocalMedia,
    closePeerConnection,

    toggleMicrophone,
    toggleCamera,
  };
}