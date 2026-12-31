import '@testing-library/jest-dom/vitest';
import { testPolicy } from '@study/server/testing/support';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vite-plus/test';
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

  class IntersectionObserverStub {
    readonly root = null;
    readonly rootMargin = '';
    readonly scrollMargin = '';
    readonly thresholds = [];

    observe() {}

    unobserve() {}

    disconnect() {}

    takeRecords() {
      return [];
    }
  }

  globalThis.IntersectionObserver = IntersectionObserverStub;
  Element.prototype.getAnimations = () => [];

  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
}

// ProseMirror reads selection geometry; jsdom provides no layout boxes.
if (typeof Range !== 'undefined') {
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect()
  });
}
