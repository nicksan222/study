/** The part of sherpa-onnx that Study uses; the package ships no declarations for its entry. */

declare module 'sherpa-onnx-node' {
  interface OfflineTtsConfig {
    model: {
      supertonic: Readonly<Record<string, string>>;
      numThreads: number;
      provider: 'cpu';
    };
  }

  interface SpeechRequest {
    text: string;
    generationConfig: {
      sid: number;
      numSteps: number;
      speed: number;
      extra: { lang: string };
    };
  }

  class OfflineTts {
    constructor(config: OfflineTtsConfig);
    generateAsync(request: SpeechRequest): Promise<{ samples: Float32Array; sampleRate: number }>;
  }

  const sherpa: { OfflineTts: typeof OfflineTts; version: string };

  export default sherpa;
}
