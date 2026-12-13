import { useCallback, useEffect, useRef, useState } from "react";

const LEVEL = 0.11;
const FADE_SECONDS = 1.8;

/**
 * Soft rain under the story, synthesised with Web Audio (no audio files):
 * a looped brown-noise bed for the body of the rain and band-passed white
 * noise for the hiss, slowly swelling so it never sounds like a loop.
 */
export function useRoomTone() {
  const contextRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const [on, setOn] = useState(false);

  const build = () => {
    const context = new AudioContext();
    const seconds = 6;
    const length = context.sampleRate * seconds;

    const noiseBuffer = (brown: boolean) => {
      const buffer = context.createBuffer(2, length, context.sampleRate);
      for (let channel = 0; channel < 2; channel += 1) {
        const data = buffer.getChannelData(channel);
        let last = 0;
        for (let index = 0; index < length; index += 1) {
          const white = Math.random() * 2 - 1;
          if (brown) {
            last = (last + 0.02 * white) / 1.02;
            data[index] = last * 3.5;
          } else {
            data[index] = white;
          }
        }
      }
      return buffer;
    };

    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);

    const body = context.createBufferSource();
    body.buffer = noiseBuffer(true);
    body.loop = true;
    const bodyFilter = context.createBiquadFilter();
    bodyFilter.type = "lowpass";
    bodyFilter.frequency.value = 900;
    body.connect(bodyFilter).connect(master);

    const hiss = context.createBufferSource();
    hiss.buffer = noiseBuffer(false);
    hiss.loop = true;
    hiss.loopStart = 0.37; // offset the loops so their seams never line up
    const hissFilter = context.createBiquadFilter();
    hissFilter.type = "bandpass";
    hissFilter.frequency.value = 3200;
    hissFilter.Q.value = 0.6;
    const hissGain = context.createGain();
    hissGain.gain.value = 0.16;
    hiss.connect(hissFilter).connect(hissGain).connect(master);

    // A very slow swell, like gusts.
    const swell = context.createOscillator();
    swell.frequency.value = 0.07;
    const swellDepth = context.createGain();
    swellDepth.gain.value = 0.06;
    swell.connect(swellDepth).connect(hissGain.gain);

    body.start();
    hiss.start(0, 0.37);
    swell.start();
    contextRef.current = context;
    gainRef.current = master;
  };

  const ramp = (to: number, seconds: number) => {
    const context = contextRef.current;
    const gain = gainRef.current?.gain;
    if (!context || !gain) return;
    gain.cancelScheduledValues(context.currentTime);
    gain.setValueAtTime(gain.value, context.currentTime);
    gain.linearRampToValueAtTime(to, context.currentTime + seconds);
  };

  const start = useCallback(() => {
    if (!contextRef.current) build();
    void contextRef.current?.resume();
    ramp(LEVEL, FADE_SECONDS);
    setOn(true);
  }, []);

  const stop = useCallback((seconds = FADE_SECONDS) => {
    ramp(0, seconds);
    setOn(false);
    const context = contextRef.current;
    window.setTimeout(() => {
      if (context && gainRef.current?.gain.value === 0) void context.suspend();
    }, seconds * 1000 + 200);
  }, []);

  const toggle = useCallback(() => (on ? stop() : start()), [on, start, stop]);

  useEffect(() => () => void contextRef.current?.close(), []);

  return { on, toggle, stop };
}
