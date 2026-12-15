import { defineTable, text } from '../../schema-builder.ts';
import { defineReferenceData } from '../../seeder.ts';

export const codes_source_origin = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_source_origin', {
  code: text({
    enum: ['attachment', 'import', 'note', 'recording', 'web']
  }).primaryKey()
});

export const codesSourceOriginSeeder = defineReferenceData(codes_source_origin);
