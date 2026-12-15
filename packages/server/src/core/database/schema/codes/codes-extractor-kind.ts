import { defineTable, text } from '../../schema-builder.ts';
import { defineReferenceData } from '../../seeder.ts';

export const codes_extractor_kind = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_extractor_kind', {
  code: text({
    enum: ['office', 'text', 'transcription', 'vision', 'web']
  }).primaryKey()
});

export const codesExtractorKindSeeder = defineReferenceData(codes_extractor_kind);
