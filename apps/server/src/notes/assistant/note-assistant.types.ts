import type { JsonValue } from '../../api/json.ts';
import type { AssistantMemory } from '../entities/assistant.entity.ts';

export interface StoredReceipt {
  readonly input: JsonValue;
  readonly result?: JsonValue;
}

/** Where a reply's Assistant context starts: the memory it follows and the turns it omits. */
export interface AssistantState {
  readonly memory: AssistantMemory | null;
  readonly characters: number;
}
