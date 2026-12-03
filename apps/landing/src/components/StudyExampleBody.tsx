import { landingCopy } from '@study/localization';
import { useSyncExternalStore } from 'react';

import { NoteExample, AnswerExample, PageExample } from './StudyDocumentExamples';
import { StudyFlashcardExample } from './StudyFlashcardExample';
import { StudyQuizExample } from './StudyQuizExample';

export type ExampleKind = 'note' | 'answer' | 'page' | 'flashcards' | 'quiz';

export interface StudyExampleProps {
  lang: 'en' | 'it';
  kind: ExampleKind;
  phase?: 'start' | 'result';
}

const subscribe = () => () => {};

const clientSnapshot = () => true;

const serverSnapshot = () => false;

const examples = {
  note: NoteExample,
  answer: AnswerExample,
  page: PageExample,
  flashcards: StudyFlashcardExample,
  quiz: StudyQuizExample
};

/** Local, authored examples use the app's presentation primitives without its account or RPC services. */
export function StudyExampleBody({ lang, kind, phase }: StudyExampleProps) {
  const c = landingCopy[lang].examples;
  const ready = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const Example = examples[kind];

  return (
    <div className="study-example" data-kind={kind}>
      <div className="example-body">
        <Example lang={lang} ready={ready} phase={phase} />
      </div>
      <p className="example-disclosure">{c.label}</p>
    </div>
  );
}
