import type { SpeechAsset } from '#core/speech';

/** One model file pinned to a revision, with the size and digest its download must have. */
export function huggingFaceAsset(
  repo: string,
  revision: string,
  filename: string,
  size: number,
  sha256: string
): SpeechAsset {
  return {
    filename,
    url: `https://huggingface.co/${repo}/resolve/${revision}/${filename}`,
    size,
    sha256
  };
}
