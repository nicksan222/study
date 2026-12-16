import { defineReferenceData } from '../../seeder.ts';
import { defineTable, text } from '../shared.ts';

export const codes_message_role = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_message_role', {
  code: text({ enum: ['assistant', 'user'] }).primaryKey()
});

export const codesMessageRoleSeeder = defineReferenceData(codes_message_role);
