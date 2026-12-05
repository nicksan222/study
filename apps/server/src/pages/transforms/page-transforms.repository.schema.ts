import {
  noteIdSchema,
  storedTransformRequestSchema,
  transformSnapshotSchema
} from '@study/contracts';

export const transformIntentSchema = storedTransformRequestSchema.extend({
  noteId: noteIdSchema.nullable(),
  instruction: transformSnapshotSchema.shape.instruction
});
