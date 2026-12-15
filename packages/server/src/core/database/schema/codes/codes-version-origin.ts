import { defineTable, text } from '../../schema-builder.ts';
import { defineReferenceData } from '../../seeder.ts';

export const codes_version_origin = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_version_origin', {
  code: text({
    enum: ['answer', 'edited', 'improve', 'instruction', 'summarize', 'typed', 'convert']
  }).primaryKey()
});

export const codesVersionOriginSeeder = defineReferenceData(codes_version_origin);
