/** Any folder of Markdown or text files, such as an export from Joplin, Bear or Apple Notes. */
import { markdownFolder } from '../../../support/markdown-notes.ts';

export const markdownProvider = markdownFolder('markdown', /\.(?:md|markdown|txt)$/i);
