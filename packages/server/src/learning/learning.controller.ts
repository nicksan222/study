import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation, ContractInput } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

import { LearningService } from './learning.service.ts';

type LearningInput<K extends keyof ContractImplementation<'learning'>> = ContractInput<
  'learning',
  K
>;

@Contract('learning')
export class LearningController implements ContractImplementation<'learning'> {
  constructor(private readonly learning: LearningService) {}

  practice(@Input() input: LearningInput<'practice'>) {
    return this.learning.practice(input);
  }

  startPractice(@Input() input: LearningInput<'startPractice'>) {
    return this.learning.startPractice(input);
  }

  stopPractice(@Input() input: LearningInput<'stopPractice'>) {
    return this.learning.stopPractice(input);
  }

  answerPracticeQuestion(@Input() input: LearningInput<'answerPracticeQuestion'>) {
    return this.learning.answerPracticeQuestion(input);
  }

  retryPracticeQuestion(@Input() input: LearningInput<'retryPracticeQuestion'>) {
    return this.learning.retryPracticeQuestion(input);
  }

  attempt(@Input() input: LearningInput<'attempt'>) {
    return this.learning.attempt(input);
  }

  answerQuestion(@Input() input: LearningInput<'answerQuestion'>) {
    return this.learning.answerQuestion(input);
  }

  finishQuiz(@Input() input: LearningInput<'finishQuiz'>) {
    return this.learning.finishQuiz(input);
  }

  startQuiz(@Input() input: LearningInput<'startQuiz'>) {
    return this.learning.startQuiz(input);
  }

  reviewCard(@Input() input: LearningInput<'reviewCard'>) {
    return this.learning.reviewCard(input);
  }

  dueCards(@Input() input: LearningInput<'dueCards'>) {
    return this.learning.dueCards(input);
  }

  studySummary(@Input() input: LearningInput<'studySummary'>) {
    return this.learning.studySummary(input);
  }

  attempts(@Input() input: LearningInput<'attempts'>) {
    return this.learning.attempts(input);
  }

  materialProgress(@Input() input: LearningInput<'materialProgress'>) {
    return this.learning.materialProgress(input);
  }

  reviewHistory(@Input() input: LearningInput<'reviewHistory'>) {
    return this.learning.reviewHistory(input);
  }
}
