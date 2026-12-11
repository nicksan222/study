import type { PagesRepository } from './pages.repository.ts';

export type PageStore = ReturnType<PagesRepository['on']>;
