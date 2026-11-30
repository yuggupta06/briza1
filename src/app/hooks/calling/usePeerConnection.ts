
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

type CameraFacingMode = "user" | "environment";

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

  const cameraFacingModeRef = useRef<CameraFacingMode>("user");
  const cameraSwitchInProgressRef = useRef(false);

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

  const [cameraFacingMode, setCameraFacingMode] =
    useState<CameraFacingMode>("user");

  const [isSwitchingCamera, setIsSwitchingCamera] =
    useState(false);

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
          video:
            callType === "video"
              ? {
                facingMode: {
                  ideal: "user",
                },
              }
              : false,
        });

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

        const initialFacingMode =
          stream.getVideoTracks()[0]?.getSettings().facingMode;

        if (
          initialFacingMode === "user" ||
          initialFacingMode === "environment"
        ) {
          cameraFacingModeRef.current = initialFacingMode;
          setCameraFacingMode(initialFacingMode);
        }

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
      if (mediaPromiseRef.current === mediaPromise) {
        mediaPromiseRef.current = null;
      }
    }
  }, [callType, createPeerConnection]);

  
const switchCamera = useCallback(async (): Promise<CameraFacingMode> => {
  if (callType !== "video") {
    throw new Error("Camera switching is only available during video calls.");
  }

  if (cameraSwitchInProgressRef.current) {
    return cameraFacingModeRef.current;
  }

  const pc = peerConnectionRef.current;
  const currentStream = localStreamRef.current;

  if (!pc || !currentStream || pc.signalingState === "closed") {
    throw new Error("The camera is not ready yet.");
  }

  const oldTrack = currentStream.getVideoTracks()[0];

  if (!oldTrack) {
    throw new Error("No active camera track was found.");
  }

  const sender = pc
    .getSenders()
    .find((item) => item.track?.kind === "video");

  if (!sender) {
    throw new Error("The video connection is not ready.");
  }

  const previousFacingMode = cameraFacingModeRef.current;

  const nextFacingMode: CameraFacingMode =
    previousFacingMode === "user" ? "environment" : "user";

  const oldSettings = oldTrack.getSettings();
  const wasCameraEnabled = oldTrack.enabled;

  let replacementStream: MediaStream | null = null;
  let cameraReleased = false;

  const isCallStillActive = () =>
    peerConnectionRef.current === pc &&
    localStreamRef.current === currentStream &&
    pc.signalingState !== "closed";

  cameraSwitchInProgressRef.current = true;
  setIsSwitchingCamera(true);
  setMediaError(null);

  try {
    // Release the current camera before requesting the other one.
    // This is important on mobile browsers that cannot open both
    // physical cameras simultaneously.
    oldTrack.stop();
    cameraReleased = true;

    replacementStream =
      await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: {
            ideal: nextFacingMode,
          },
        },
      });

    const newTrack = replacementStream.getVideoTracks()[0];

    if (!newTrack) {
      throw new Error("The selected camera could not be started.");
    }

    if (!isCallStillActive()) {
      replacementStream.getTracks().forEach((track) => track.stop());
      throw new Error("The call connection was closed.");
    }

    newTrack.enabled = wasCameraEnabled;

    // Replace the outgoing WebRTC video track.
    await sender.replaceTrack(newTrack);

    if (!isCallStillActive()) {
      replacementStream.getTracks().forEach((track) => track.stop());
      throw new Error("The call connection was closed.");
    }

    const updatedStream = new MediaStream([
      ...currentStream.getAudioTracks(),
      newTrack,
    ]);

    localStreamRef.current = updatedStream;
    setLocalStream(updatedStream);

    cameraFacingModeRef.current = nextFacingMode;
    setCameraFacingMode(nextFacingMode);

    return nextFacingMode;
  } catch (error) {
    replacementStream?.getTracks().forEach((track) => {
      track.stop();
    });

    // If switching failed after releasing the old camera,
    // attempt to restore the previous camera.
    if (cameraReleased && isCallStillActive()) {
      let restoredStream: MediaStream | null = null;

      try {
        restoredStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: oldSettings.deviceId
            ? {
                deviceId: {
                  exact: oldSettings.deviceId,
                },
              }
            : {
                facingMode: {
                  ideal: previousFacingMode,
                },
              },
        });

        const restoredTrack = restoredStream.getVideoTracks()[0];

        if (!restoredTrack) {
          throw new Error("Could not restore the previous camera.");
        }

        if (!isCallStillActive()) {
          restoredStream.getTracks().forEach((track) => track.stop());
          throw new Error("The call connection was closed.");
        }

        restoredTrack.enabled = wasCameraEnabled;

        await sender.replaceTrack(restoredTrack);

        const restoredLocalStream = new MediaStream([
          ...currentStream.getAudioTracks(),
          restoredTrack,
        ]);

        localStreamRef.current = restoredLocalStream;
        setLocalStream(restoredLocalStream);

        cameraFacingModeRef.current = previousFacingMode;
        setCameraFacingMode(previousFacingMode);
      } catch (restoreError) {
        restoredStream?.getTracks().forEach((track) => {
          track.stop();
        });

        console.error("Failed to restore previous camera:", restoreError);
      }
    }

    const message =
      error instanceof Error
        ? error.message
        : "Unable to switch cameras.";

    setMediaError(message);
    throw error;
  } finally {
    cameraSwitchInProgressRef.current = false;
    setIsSwitchingCamera(false);
  }
}, [callType]);


  const closePeerConnection = useCallback(() => {
    const pc = peerConnectionRef.current;
    const stream = localStreamRef.current;

    peerConnectionRef.current = null;
    localStreamRef.current = null;
    mediaPromiseRef.current = null;

    cameraFacingModeRef.current = "user";
    cameraSwitchInProgressRef.current = false;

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
    setCameraFacingMode("user");
    setIsSwitchingCamera(false);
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

    cameraFacingMode,
    isSwitchingCamera,

    createPeerConnection,
    startLocalMedia,
    closePeerConnection,

    toggleMicrophone,
    toggleCamera,
    switchCamera,
  };
}
