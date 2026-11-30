import  {useRef,useCallback,useEffect} from "react"

type RingtoneType = "incoming" | "outgoing";

export function useCallRingtone() {
  const audioContextRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<number | null>(null);

  const stopRingtone = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    const context = audioContextRef.current;
    audioContextRef.current = null;

    if (context && context.state !== "closed") {
      void context.close().catch(() => {});
    }
  }, []);

  const startRingtone = useCallback(
    (type: RingtoneType) => {
      stopRingtone();

      if (
        typeof window === "undefined" ||
        typeof window.AudioContext === "undefined"
      ) {
        return;
      }

      const context = new window.AudioContext();
      audioContextRef.current = context;

      const playTone = (
        frequency: number,
        delay: number,
        duration: number
      ) => {
        if (context.state === "closed") return;

        const oscillator = context.createOscillator();
        const gain = context.createGain();

        const startAt = context.currentTime + delay;
        const endAt = startAt + duration;

        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, startAt);

        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(
          0.055,
          startAt + 0.025
        );
        gain.gain.setValueAtTime(0.055, endAt - 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

        oscillator.connect(gain);
        gain.connect(context.destination);

        oscillator.start(startAt);
        oscillator.stop(endAt);

        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
        };
      };

      const playPattern = () => {
        if (type === "incoming") {
          playTone(480, 0, 0.35);
          playTone(620, 0.42, 0.35);
        } else {
          playTone(440, 0, 0.55);
          playTone(440, 0.8, 0.55);
        }
      };

      const begin = () => {
        if (audioContextRef.current !== context) return;

        playPattern();

        intervalRef.current = window.setInterval(
          playPattern,
          type === "incoming" ? 2400 : 3200
        );
      };

      if (context.state === "suspended") {
        void context.resume().then(begin).catch(() => {});
      } else {
        begin();
      }
    },
    [stopRingtone]
  );

  useEffect(() => {
    return stopRingtone;
  }, [stopRingtone]);

  return {
    startRingtone,
    stopRingtone,
  };
}
