import { PauseIcon, RetryIcon, SoundOffIcon, SoundOnIcon, StartIcon } from '@study/icons';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, RefObject } from 'react';

import { IconButton } from './icon-button.tsx';

type Playback = 'paused' | 'playing' | 'ended';

type ShortPlayerProps = Readonly<{
  /** Missing until the video has loaded; the picture stands in for it. */
  src: string | undefined;
  poster: string | undefined;
  active: boolean;
  /** Holds the video where it is, such as while a dialog covers it. */
  paused: boolean;
  muted: boolean;
  /** Whether the video has any sound to turn off. */
  voiced: boolean;
  labels: Readonly<{
    play: string;
    pause: string;
    replay: string;
    position: string;
    soundOn: string;
    soundOff: string;
  }>;
  onMutedChange: (muted: boolean) => void;
  /** The video began to play, or it is on screen and waits for someone to start it. */
  onSeen?: () => void;
  /** The browser cannot play the video. */
  onError?: () => void;
}>;

/** Plays while its slide fills the feed, and goes back to the start when it leaves. */
export function ShortPlayer(props: ShortPlayerProps) {
  const { src, poster, active, paused, muted, voiced, labels, onMutedChange } = props;
  const hidden = useSyncExternalStore(watchVisibility, () => document.hidden);
  const { video, start, hold, seek } = usePlaybackWhileActive({
    src,
    active,
    paused: paused || hidden,
    onMutedChange,
    onSeen: props.onSeen
  });
  const [playback, setPlayback] = useState<Playback>('paused');

  const toggle = () => {
    if (playback === 'playing') hold();
    else void start();
  };

  return (
    <div className="ui-short-player" data-playback={playback}>
      {poster !== undefined && <img className="ui-short-backdrop" src={poster} alt="" />}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the captions are drawn into the video */}
      <video
        ref={video}
        src={src}
        poster={poster}
        muted={muted}
        playsInline
        preload="auto"
        onPlay={() => {
          setPlayback('playing');
          props.onSeen?.();
        }}
        onPause={() => setPlayback('paused')}
        onEnded={() => setPlayback('ended')}
        // Another source stops the video without pausing it.
        onEmptied={() => setPlayback('paused')}
        onError={props.onError}
      />
      <button
        type="button"
        className="ui-short-toggle"
        aria-label={toggleLabel(playback, labels)}
        disabled={src === undefined}
        onClick={toggle}
      >
        <span className="ui-short-toggle-mark">
          <ToggleMark playback={playback} />
        </span>
      </button>
      <PositionControl
        video={video}
        label={labels.position}
        disabled={src === undefined}
        onSeek={seek}
      />
      {voiced && (
        <span className="ui-short-sound">
          <IconButton
            label={muted ? labels.soundOn : labels.soundOff}
            size="icon"
            variant="secondary"
            onClick={() => onMutedChange(!muted)}
          >
            {muted ? <SoundOffIcon /> : <SoundOnIcon />}
          </IconButton>
        </span>
      )}
    </div>
  );
}

function ToggleMark({ playback }: Readonly<{ playback: Playback }>) {
  if (playback === 'playing') return <PauseIcon aria-hidden />;

  return playback === 'ended' ? <RetryIcon aria-hidden /> : <StartIcon aria-hidden />;
}

function toggleLabel(playback: Playback, labels: ShortPlayerProps['labels']) {
  if (playback === 'playing') return labels.pause;

  return playback === 'ended' ? labels.replay : labels.play;
}

function PositionControl({
  video,
  label,
  disabled,
  onSeek
}: Readonly<{
  video: RefObject<HTMLVideoElement | null>;
  label: string;
  disabled: boolean;
  onSeek: (seconds: number) => void;
}>) {
  const [seconds, setSeconds] = useState(0);
  const [length, setLength] = useState(0);

  useEffect(() => {
    const element = video.current;

    if (element === null) return;

    const read = () => {
      setSeconds(element.currentTime);
      setLength(Number.isFinite(element.duration) ? element.duration : 0);
    };
    const changes = ['timeupdate', 'durationchange', 'seeked', 'emptied'] as const;

    for (const change of changes) element.addEventListener(change, read);

    return () => {
      for (const change of changes) element.removeEventListener(change, read);
    };
  }, [video]);

  return (
    <input
      type="range"
      className="ui-short-position"
      aria-label={label}
      aria-valuetext={`${clock(seconds)} / ${clock(length)}`}
      min={0}
      max={length}
      step={0.1}
      value={seconds}
      disabled={disabled}
      style={{ '--played': length === 0 ? 0 : seconds / length } as CSSProperties}
      onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
    />
  );
}

function clock(seconds: number) {
  const whole = Math.floor(seconds);

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function usePlaybackWhileActive({
  src,
  active,
  paused,
  onMutedChange,
  onSeen
}: Pick<ShortPlayerProps, 'src' | 'active' | 'paused' | 'onMutedChange' | 'onSeen'>) {
  const video = useRef<HTMLVideoElement>(null);
  const playWhenUncovered = useRef(false);
  /** Kept until the slide leaves, so a new drawing does not start what someone had paused. */
  const heldByViewer = useRef(false);

  const start = async () => {
    heldByViewer.current = false;

    if (video.current && (await play(video.current, onMutedChange)) === 'refused') onSeen?.();
  };

  const hold = () => {
    heldByViewer.current = true;
    video.current?.pause();
  };

  const seek = (seconds: number) => {
    if (video.current) video.current.currentTime = seconds;
  };

  const startWhenShown = useEffectEvent(() => {
    if (heldByViewer.current) return;

    if (prefersStillness()) onSeen?.();
    else if (paused) playWhenUncovered.current = true;
    else void start();
  });

  const startAgain = useEffectEvent(start);

  useEffect(() => {
    const element = video.current;

    if (element === null || src === undefined) return;

    if (active) {
      startWhenShown();

      return;
    }

    heldByViewer.current = false;
    element.pause();

    // Any seek drops the cover, even one to where the video already is.
    if (element.currentTime > 0) element.currentTime = 0;
  }, [src, active]);

  useEffect(() => {
    const element = video.current;

    if (!paused || element === null) return;

    if (!element.paused) playWhenUncovered.current = true;

    element.pause();

    return () => {
      if (playWhenUncovered.current) void startAgain();

      playWhenUncovered.current = false;
    };
  }, [paused]);

  return { video, start, hold, seek };
}

function watchVisibility(changed: () => void) {
  document.addEventListener('visibilitychange', changed);

  return () => document.removeEventListener('visibilitychange', changed);
}

/** Someone who asked for less motion starts each video themselves. */
function prefersStillness() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Browsers refuse sound before the first tap on a page, so that first video starts silent. Some
 * refuse that too, and leave the start to a tap.
 */
async function play(video: HTMLVideoElement, onMutedChange: (muted: boolean) => void) {
  try {
    await video.play();

    return 'started';
  } catch (error) {
    if (!isRefusal(error)) return 'failed';

    if (video.muted) return 'refused';
  }

  video.muted = true;
  onMutedChange(true);

  return video.play().then(
    () => 'started',
    (error: unknown) => (isRefusal(error) ? 'refused' : 'failed')
  );
}

const isRefusal = (error: unknown) =>
  error instanceof DOMException && error.name === 'NotAllowedError';
