import { defineTable, text } from '../../schema-builder.ts';
import { defineReferenceData } from '../../seeder.ts';

export const codes_title_source = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_title_source', {
  code: text({ enum: ['generated', 'provisional', 'user'] }).primaryKey()
});

export const codesTitleSourceSeeder = defineReferenceData(codes_title_source);
