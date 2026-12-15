import { blockKinds } from '../../../../sources/entities/document.entity.ts';
import { defineTable, text } from '../../schema-builder.ts';
import { defineReferenceData } from '../../seeder.ts';

export const codes_block_kind = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_block_kind', {
  code: text({
    enum: blockKinds
  }).primaryKey()
});

// Migrations own these vocabularies; referencing columns take their enum values.
export const codesBlockKindSeeder = defineReferenceData(codes_block_kind);
