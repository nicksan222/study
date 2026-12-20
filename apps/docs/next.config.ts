import { createMDX } from 'fumadocs-mdx/next';
import type { NextConfig } from 'next';

import { base } from './lib/base.ts';

const config: NextConfig = {
  output: 'export',
  basePath: base,
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
  transpilePackages: ['@study/consent', '@study/localization']
};

export default createMDX()(config);
