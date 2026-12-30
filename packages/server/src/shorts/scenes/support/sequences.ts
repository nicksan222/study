import type { SequenceName } from '../../entities/short-sequence.entity.ts';
import type { SceneName } from './scenes.ts';

/** One step of a sequence: what it is for, and the presets that do it well. */
interface SequenceStep {
  readonly purpose: string;
  readonly scenes: readonly SceneName[];
}

/** One tested order of scenes. The rest of Study learns about a sequence only from what is here. */
interface Sequence {
  /** Tells the planner when this order fits, as the end of "Use it ...". */
  readonly use: string;
  /** It is about pictures: without any it is never chosen, and each one it is given is shown. */
  readonly needsPictures?: true;
  readonly steps: readonly SequenceStep[];
}

/** Tested orders of scenes, so a writer only has to fill them in. */
export const sequences: Readonly<Record<SequenceName, Sequence>> = {
  explain_concept: {
    use: 'to explain one idea from the beginning.',
    steps: [
      { purpose: 'Ask what the idea answers.', scenes: ['big_question', 'surprising_number'] },
      {
        purpose: 'Name the idea and say what it means.',
        scenes: ['definition', 'teacher', 'illustration', 'expert_quote']
      },
      {
        purpose: 'Show how it works, or everything it is made of.',
        scenes: [
          'steps',
          'cause_effect',
          'cycle',
          'parts',
          'layers',
          'tree',
          'key_points',
          'line_chart'
        ]
      },
      { purpose: 'Tie it to something familiar.', scenes: ['analogy', 'before_after'] },
      { purpose: 'Leave one sentence.', scenes: ['takeaway'] }
    ]
  },
  bust_myth: {
    use: 'when the material corrects something people often believe.',
    steps: [
      { purpose: 'State the wrong belief.', scenes: ['common_myth'] },
      { purpose: 'React to it.', scenes: ['surprised_reaction', 'puzzled_student'] },
      {
        purpose: 'Give the evidence.',
        scenes: [
          'percentage',
          'bars',
          'shares',
          'line_chart',
          'cause_effect',
          'expert_quote',
          'teacher'
        ]
      },
      {
        purpose: 'Put the belief beside the truth.',
        scenes: ['side_by_side', 'before_after', 'checklist']
      },
      { purpose: 'Leave the corrected sentence.', scenes: ['takeaway'] }
    ]
  },
  character_story: {
    use: 'for history, literature, or any idea that can happen to someone.',
    steps: [
      { purpose: 'Set the place and the situation.', scenes: ['storyteller'] },
      { purpose: 'Let someone have the problem.', scenes: ['puzzled_student', 'dialogue'] },
      { purpose: 'Bring in the idea.', scenes: ['dialogue', 'debate', 'teacher'] },
      {
        purpose: 'Show what changes.',
        scenes: ['before_after', 'cause_effect', 'timeline', 'surprised_reaction']
      },
      { purpose: 'Say what the story teaches.', scenes: ['takeaway', 'memory_trick'] }
    ]
  },
  compare_two: {
    use: 'for two things that are easy to confuse.',
    steps: [
      { purpose: 'Ask what sets them apart.', scenes: ['big_question', 'bold_claim'] },
      { purpose: 'Compare them point by point.', scenes: ['side_by_side', 'venn', 'table'] },
      { purpose: 'Give examples of each.', scenes: ['groups', 'bars', 'spectrum', 'matrix'] },
      { purpose: 'Give a way to tell them apart.', scenes: ['decision', 'memory_trick'] },
      { purpose: 'Check it.', scenes: ['quick_quiz'] }
    ]
  },
  step_by_step: {
    use: 'for a method, a formula or an exercise.',
    steps: [
      { purpose: 'Say what it solves.', scenes: ['bold_claim', 'big_question'] },
      { purpose: 'Show the tool.', scenes: ['formula', 'definition', 'code'] },
      { purpose: 'List the steps, or how to choose between them.', scenes: ['steps', 'decision'] },
      { purpose: 'Do one example.', scenes: ['worked_example', 'code'] },
      { purpose: 'Say the step people forget.', scenes: ['checklist', 'memory_trick', 'takeaway'] }
    ]
  },
  exam_drill: {
    use: 'to test what the student already studied.',
    steps: [
      { purpose: 'Open with what the exam asks.', scenes: ['bold_claim', 'surprising_number'] },
      {
        purpose: 'Recall the core in one scene.',
        scenes: ['definition', 'formula', 'timeline', 'key_points', 'vocabulary']
      },
      { purpose: 'Ask the first question.', scenes: ['quick_quiz'] },
      { purpose: 'Ask a harder one.', scenes: ['quick_quiz'] },
      { purpose: 'Leave the answer to remember.', scenes: ['memory_trick', 'takeaway'] }
    ]
  },
  full_list: {
    use: 'when everything in a list has to be learned: vocabulary, dates, parts, rules. Any length.',
    steps: [
      {
        purpose: 'Say what the list is and why it matters.',
        scenes: ['bold_claim', 'big_question', 'surprising_number']
      },
      {
        purpose: 'Give the whole list, leaving nothing out. Group it by meaning if it is long.',
        scenes: ['vocabulary', 'key_points', 'timeline', 'groups', 'table', 'tree', 'parts']
      },
      { purpose: 'Help it stick.', scenes: ['memory_trick', 'analogy'] },
      { purpose: 'Check a few of the entries.', scenes: ['quick_quiz'] }
    ]
  },
  picture_tour: {
    use: 'when the material has pictures worth explaining. Give every picture its own scene.',
    needsPictures: true,
    steps: [
      { purpose: 'Open on the strongest picture.', scenes: ['full_picture'] },
      {
        purpose: 'Give each picture, or each detail that matters, one scene.',
        scenes: ['picture_detail', 'picture_notes', 'full_picture', 'two_pictures']
      },
      { purpose: 'Say what the pictures show together.', scenes: ['cause_effect', 'parts'] },
      { purpose: 'Check it or leave one sentence.', scenes: ['quick_quiz', 'takeaway'] }
    ]
  }
};

/** Whether a short that follows this sequence is about pictures. */
export const needsPictures = (sequence: SequenceName | undefined): boolean =>
  sequence !== undefined && sequences[sequence].needsPictures === true;
