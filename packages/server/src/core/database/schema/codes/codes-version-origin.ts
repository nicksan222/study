import { defineReferenceData } from '../../seeder.ts';
import { defineTable, text } from '../shared.ts';

export const codes_version_origin = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_version_origin', {
  code: text({
    enum: ['answer', 'edited', 'improve', 'instruction', 'summarize', 'typed', 'convert']
  }).primaryKey()
});

export const codesVersionOriginSeeder = defineReferenceData(codes_version_origin);
