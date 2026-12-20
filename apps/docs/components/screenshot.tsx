import { base } from '@/lib/base';
import { devices, published, screenshots } from '@/lib/screenshots';
import type { Shot } from '@/lib/screenshots';

interface ScreenshotProps {
  shot: Shot;
  /** What the capture shows, for readers who cannot see it. */
  alt: string;
}

/**
 * A capture of the app from the end-to-end baselines, in the reader's theme. A capture the
 * suite takes only in the dark theme shows in both.
 */
export function Screenshot({ shot, alt }: ScreenshotProps) {
  const capture = screenshots[shot];
  const { width, height } = devices[capture.device];
  const image = { width, height, loading: 'lazy', decoding: 'async' } as const;

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border bg-fd-card shadow-sm">
      {capture.light ? (
        <>
          <img
            {...image}
            alt={alt}
            src={base + published(shot, 'light')}
            className="block h-auto w-full dark:hidden"
          />
          <img
            {...image}
            alt={alt}
            src={base + published(shot, 'dark')}
            className="hidden h-auto w-full dark:block"
          />
        </>
      ) : (
        <img
          {...image}
          alt={alt}
          src={base + published(shot, 'dark')}
          className="block h-auto w-full"
        />
      )}
    </figure>
  );
}
