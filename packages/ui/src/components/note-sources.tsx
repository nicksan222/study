import { semanticPart as part } from './semantic-part';

import './note-sources.css';

/** A subject's materials beside the note: a list, then one material with its quote action. */
export const NoteSources = {
  Root: part('section', 'note-sources'),
  Header: part('header', 'note-sources-header'),
  Title: part('h2', 'note-sources-title'),
  List: part('div', 'note-sources-list'),
  Quote: part('footer', 'note-sources-quote'),
  Hint: part('p', 'note-sources-hint')
};
