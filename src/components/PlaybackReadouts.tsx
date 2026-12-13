import { formatTime, useClock } from "../playbackClock";
import { SignalWaveform } from "./SignalWaveform";

interface PlayerProgressProps {
  fallbackDuration: number;
  isPlaying: boolean;
  isSearching: boolean;
  tuning: boolean;
  onSeek: (seconds: number) => void;
}

/** The waveform and time row: the only parts of the console that move with the clock. */
export function PlayerProgress({ fallbackDuration, isPlaying, isSearching, tuning, onSeek }: PlayerProgressProps) {
  // Whole seconds are plenty for a 3-hour story and keep re-renders to one a second.
  const seconds = useClock((clock) => Math.floor(clock.currentTime));
  const duration = useClock((clock) => clock.duration);
  const shownDuration = duration || fallbackDuration;
  const progress = tuning ? 0.5 : duration > 0 ? Math.min(1, seconds / duration) : 0;

  return (
    <div className="player-progress">
      <SignalWaveform
        progress={progress}
        isPlaying={isPlaying}
        isSearching={isSearching}
        disabled={tuning || duration <= 0}
        onSeek={(fraction) => {
          if (duration > 0) onSeek(fraction * duration);
        }}
      />
      <div className="time-row">
        <span>{formatTime(seconds)}</span>
        <span>{formatTime(shownDuration)}</span>
      </div>
    </div>
  );
}

export function AmbientProgress({ fallbackDuration }: { fallbackDuration: number }) {
  const seconds = useClock((clock) => Math.floor(clock.currentTime));
  const duration = useClock((clock) => clock.duration) || fallbackDuration;
  return (
    <>
      <span className="ambient-progress"><i style={{ transform: `scaleX(${duration ? seconds / duration : 0})` }} /></span>
      <span className="ambient-time">{formatTime(seconds)} / {formatTime(duration)}</span>
    </>
  );
}
