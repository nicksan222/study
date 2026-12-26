declare module 'playwright-core/lib/coreBundle' {
  type ComparisonOptions = {
    threshold: number;
    maxDiffPixels: number;
    maxDiffPixelRatio: number;
  };

  const core: {
    utils: {
      getComparator: (
        mimeType: 'image/png'
      ) => (
        actual: Buffer,
        expected: Buffer,
        options: ComparisonOptions
      ) => { errorMessage: string; diff: Buffer } | null;
    };
  };

  export default core;
}

declare module 'playwright-core/lib/utilsBundle' {
  type Png = { width: number; height: number; data: Buffer };

  const image: {
    PNG: {
      new (size: { width: number; height: number }): Png;
      sync: {
        read: (buffer: Buffer) => Png;
        write: (png: Png, options: { deflateLevel: number }) => Buffer;
      };
    };
  };

  export default image;
}
