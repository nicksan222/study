import { contentInputKey } from '../../api/inputs.ts';
import type { ContentInput } from '../../api/inputs.ts';

/** Fields a generation request rule reads. */
type GenerationRequest = {
  projectId?: unknown;
  kind: 'flashcards' | 'quiz';
  inputs: readonly ContentInput[];
  questionSpec?: unknown;
  quizConfig?: unknown;
};

/** Rules for requesting material generation. */
export class RequestMaterialGenerationValidation {
  private constructor() {}

  /**
   * A request names a project and at least one distinct input; a question spec or quiz
   * configuration only applies to quizzes, and never both at once.
   */
  static consistentRequest(value: GenerationRequest): boolean {
    return (
      new Set(value.inputs.map(contentInputKey)).size === value.inputs.length &&
      (value.questionSpec === undefined || value.kind === 'quiz') &&
      (value.quizConfig === undefined ||
        (value.kind === 'quiz' && value.questionSpec === undefined)) &&
      value.projectId !== undefined &&
      value.inputs.length > 0
    );
  }
}
