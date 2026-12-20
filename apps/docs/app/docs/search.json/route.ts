import { createFromSource } from 'fumadocs-core/search/server';

import { source } from '@/lib/source';

// The search index for both languages, exported as a static file the dialog filters by locale.
export const revalidate = false;

export const { staticGET: GET } = createFromSource(source);
