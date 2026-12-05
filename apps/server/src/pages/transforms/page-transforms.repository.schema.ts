import { noteIdSchema } from '../../api/ids.ts';
import {
  storedTransformRequestSchema,
  transformSnapshotSchema
} from '../entities/page-transform.entity.ts';

export const transformIntentSchema = storedTransformRequestSchema.extend({
  noteId: noteIdSchema.nullable(),
  instruction: transformSnapshotSchema.shape.instruction
});
