import { voiceFilePcm } from '../fixtures/voice/samples.ts';

// Issue attachments stay external because the report grants no redistribution license.
// https://github.com/handy-computer/transcribe.cpp/issues/252
export function loadRegressionClips(directory: string) {
  const clips = [
    {
      name: 'clip-5.04s-empty.wav',
      samples: 80_640,
      reference: 'By no possible supposition could this stranger, Fitzroy Simpson, have caused'
    },
    {
      name: 'clip-10.56s-cut-off.wav',
      samples: 168_960,
      reference:
        'His bridle is missing, so that Simpson must have put this on. Then, having left the door open behind him, he was leading the horse away over the moor,'
    }
  ];

  return Promise.all(
    clips.map(async (clip) => ({
      ...clip,
      pcm: await voiceFilePcm(`${directory}/${clip.name}`)
    }))
  );
}
