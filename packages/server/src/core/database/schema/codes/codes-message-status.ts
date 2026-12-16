import { defineReferenceData } from '../../seeder.ts';
import { defineTable, text } from '../shared.ts';

export const codes_message_status = defineTable({
  role: 'internal',
  reason: 'Closed vocabulary for schema constraints'
})('codes_message_status', {
  code: text({ enum: ['complete', 'pending', 'writing', 'failed'] }).primaryKey()
});

export const codesMessageStatusSeeder = defineReferenceData(codes_message_status);
