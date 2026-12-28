import type { Locator } from 'playwright';

/**
 * What a player holds: its checksum, container and size, how much its first and last pictures
 * differ, and how loud it gets.
 */
export function videoFile(video: Locator) {
  return video.evaluate(async (element: HTMLVideoElement) => {
    const { videoWidth: width, videoHeight: height, duration, currentSrc } = element;
    const bytes = await (await fetch(currentSrc)).arrayBuffer();
    const probe = document.createElement('video');
    const canvas = new OffscreenCanvas(90, 160);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;

    const pictureAt = async (seconds: number) => {
      const shown = new Promise((resolve) => {
        probe.requestVideoFrameCallback(resolve);
      });

      probe.currentTime = seconds;
      await shown;
      context.drawImage(probe, 0, 0, canvas.width, canvas.height);

      return context.getImageData(0, 0, canvas.width, canvas.height).data;
    };

    probe.muted = true;
    probe.src = currentSrc;
    const first = await pictureAt(0.1);
    const last = await pictureAt(duration - 0.5);
    const changed = first.filter((value, index) => Math.abs(value - last[index]!) > 24).length;
    const colours = new Set(new Uint32Array(first.buffer)).size;
    const sound = await new OfflineAudioContext(1, 1, 44_100)
      .decodeAudioData(bytes.slice(0))
      .then((audio) =>
        audio.getChannelData(0).reduce((peak, at) => Math.max(peak, Math.abs(at)), 0)
      )
      .catch(() => 0);

    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

    return {
      checksum: digest.toHex(),
      width,
      height,
      duration,
      container: new TextDecoder().decode(bytes.slice(4, 8)),
      colours,
      changed: changed / first.length,
      sound
    };
  });
}
