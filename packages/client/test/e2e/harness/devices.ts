import type { Page } from 'playwright';

/** Every screenshot is one whole device viewport at 1× density. */
export const devices = {
  desktop: { viewport: { width: 1440, height: 900 }, touch: false },
  tablet: { viewport: { width: 834, height: 1112 }, touch: true },
  phone: { viewport: { width: 390, height: 844 }, touch: true }
} as const;

export type Device = keyof typeof devices;

/** Handheld devices take the phone presentation, which ignores the saved text size. */
export function expectedZoomPercent(device: Device, savedZoomPercent: number): number {
  return devices[device].touch ? 100 : savedZoomPercent;
}

/** `<name>-<device>`, then `-light` and `-it` when the page differs from the dark English default. */
export function captureName(
  name: string,
  device: Device,
  page: { colorScheme: string; language: string }
): string {
  return [
    name,
    device,
    page.colorScheme === 'light' ? 'light' : undefined,
    page.language === 'en' ? undefined : page.language
  ]
    .filter(Boolean)
    .join('-');
}

/**
 * Switches the page to another device. Chromium keeps coarse-pointer media results after touch
 * emulation ends, so a journey that has become handheld cannot return to the desktop.
 */
export function deviceSwitcher(page: Page, initial: Device) {
  let current = initial;

  return {
    get current() {
      return current;
    },
    async set(device: Device) {
      if (devices[current].touch && !devices[device].touch)
        throw new Error(`Capture desktop screens before switching to the ${current}`);

      const { viewport, touch } = devices[device];

      await page.setViewportSize(viewport);

      if (touch) {
        // A desktop context cannot become mobile through Playwright, so emulate it like isMobile.
        // Chromium drops a session's emulation when it detaches, so the session stays open.
        const session = await page.context().newCDPSession(page);

        await session.send('Emulation.setTouchEmulationEnabled', {
          enabled: true,
          maxTouchPoints: 5
        });
        await session.send('Emulation.setDeviceMetricsOverride', {
          ...viewport,
          deviceScaleFactor: 1,
          mobile: true
        });
        // Touch devices draw overlay scrollbars, so none reserves a gutter beside the content.
        await session.send('Emulation.setScrollbarsHidden', { hidden: true });
      }

      current = device;
    },
    /** Behavior-only resizes are fine once `set` restores the device before a capture. */
    assertViewport(name: string) {
      const actual = page.viewportSize();
      const { width, height } = devices[current].viewport;

      if (actual?.width !== width || actual.height !== height)
        throw new Error(
          `Screenshot ${name} needs the ${current} viewport ${width}×${height}, not ` +
            `${actual?.width}×${actual?.height}; call setDevice() or restore the viewport first`
        );
    }
  };
}
