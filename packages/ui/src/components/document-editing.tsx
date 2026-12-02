import { semanticPart } from './semantic-part';

import './material-library.css';

export const DocumentEditing = {
  Comparison: semanticPart('div', 'document-comparison'),
  Editor: semanticPart('section', 'reader-history document-writing'),
  Blocks: semanticPart('fieldset', 'document-editor'),
  BlockActions: semanticPart('div', 'document-block-actions'),
  Proposal: semanticPart('section', 'reader-history')
};
