import { defineReferenceData } from '../../seeder.ts';
import { defineTable, text } from '../shared.ts';

export const codes_source_kind = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_source_kind', {
  code: text({
    enum: [
      'archive',
      'audio',
      'code',
      'document',
      'image',
      'link',
      'note',
      'other',
      'pdf',
      'slides',
      'spreadsheet',
      'text',
      'video',
      'web'
    ]
  }).primaryKey()
});

export const codesSourceKindSeeder = defineReferenceData(codes_source_kind);
