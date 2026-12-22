import { missingCaptureFonts } from '@study/tooling/testing/capture-fonts';

/** The baselines were rendered on Linux x64. */
export function assertCapturePlatform(
  platform: string = process.platform,
  architecture: string = process.arch
): void {
  if (platform !== 'linux' || architecture !== 'x64')
    throw new Error(
      `E2E screenshots require the Linux x64 devcontainer; received ${platform}/${architecture}`
    );
}

export default async function verifyCaptureEnvironment(): Promise<void> {
  assertCapturePlatform();
  const missing = await missingCaptureFonts();

  if (missing.length > 0)
    throw new Error(
      `E2E screenshots need fonts that are not installed: ${missing.join(', ')}. Run \`bun run check:setup\`, or use the devcontainer.`
    );
}
