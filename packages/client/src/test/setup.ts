import '@testing-library/jest-dom/vitest';
import { testPolicy } from '@study/server/testing/support';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vite-plus/test';

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}

configure({ asyncUtilTimeout: testPolicy.asyncTimeout });
afterEach(cleanup);

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {}
    })
  });

  class ResizeObserverStub {
    observe() {}

    unobserve() {}

    disconnect() {}
  }

  globalThis.ResizeObserver = ResizeObserverStub;
  Element.prototype.getAnimations = () => [];

  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();

  // jsdom has no top layer or layout, which UI SDK popups read. Strict mode reports misused parts.
  globalThis.__UI_SDK_STRICT__ = true;
  HTMLElement.prototype.showPopover = () => {};
  HTMLElement.prototype.hidePopover = () => {};
  Element.prototype.checkVisibility = () => true;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  document.elementFromPoint = () => null;
  document.elementsFromPoint = () => [];

  // jsdom's stylesheet hides every popover, and showPopover above cannot reveal them.
  const popoverStyle = document.createElement('style');

  popoverStyle.textContent = '[popover]:not([hidden]) { display: block !important }';
  document.head.append(popoverStyle);
}

// ProseMirror reads selection geometry; jsdom provides no layout boxes.
if (typeof Range !== 'undefined') {
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect()
  });
}
