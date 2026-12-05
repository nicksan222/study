import { Contract } from '../core/rpc/contract.decorator.ts';
import type { ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { LearningService } from './learning.service.ts';

type Input<K extends keyof LearningService> = LearningService[K] extends (
  input: infer I
) => unknown
  ? I
  : never;

@Contract('learning')
export class LearningController implements ContractImplementation<'learning'> {
  constructor(private readonly learning: LearningService) {}

  practice(input: Input<'practice'>) {
    return this.learning.practice(input);
  }

  startPractice(input: Input<'startPractice'>) {
    return this.learning.startPractice(input);
  }

  stopPractice(input: Input<'stopPractice'>) {
    return this.learning.stopPractice(input);
  }

  answerPracticeQuestion(input: Input<'answerPracticeQuestion'>) {
    return this.learning.answerPracticeQuestion(input);
  }

  retryPracticeQuestion(input: Input<'retryPracticeQuestion'>) {
    return this.learning.retryPracticeQuestion(input);
  }

  attempt(input: Input<'attempt'>) {
    return this.learning.attempt(input);
  }

  answerQuestion(input: Input<'answerQuestion'>) {
    return this.learning.answerQuestion(input);
  }

  finishQuiz(input: Input<'finishQuiz'>) {
    return this.learning.finishQuiz(input);
  }

  startQuiz(input: Input<'startQuiz'>) {
    return this.learning.startQuiz(input);
  }

  reviewCard(input: Input<'reviewCard'>) {
    return this.learning.reviewCard(input);
  }

  dueCards(input: Input<'dueCards'>) {
    return this.learning.dueCards(input);
  }

  studySummary(input: Input<'studySummary'>) {
    return this.learning.studySummary(input);
  }

  attempts(input: Input<'attempts'>) {
    return this.learning.attempts(input);
  }

  materialProgress(input: Input<'materialProgress'>) {
    return this.learning.materialProgress(input);
  }

  reviewHistory(input: Input<'reviewHistory'>) {
    return this.learning.reviewHistory(input);
  }
}
