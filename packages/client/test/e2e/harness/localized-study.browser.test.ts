import { catalogs } from '@study/localization';
import {
  assistantAgentNames,
  defaultQuizSettings,
  Language,
  replyInputSchema,
  replyOutputSchema
} from '@study/server/api';

import { test } from './index.ts';

const assistant = {
  id: assistantAgentNames.assistant,
  input: replyInputSchema,
  output: replyOutputSchema
};

test.use({ aiEnabled: true });

for (const fixture of [
  {
    language: Language.ENGLISH,
    locale: 'english',
    subject: 'Water cycle',
    filename: 'clouds.txt',
    text: 'Cooling water vapor condenses and forms clouds.',
    quiz: 'Cloud formation',
    question: 'How do clouds form?',
    answer: 'Cooling water vapor condenses.',
    chat: 'How clouds form'
  },
  {
    language: Language.ITALIAN,
    locale: 'italian',
    subject: 'Ciclo dell’acqua',
    filename: 'nuvole.txt',
    text: 'Il vapore acqueo si raffredda e si condensa formando le nuvole.',
    quiz: 'Formazione delle nuvole',
    question: 'Come si formano le nuvole?',
    answer: 'Il vapore acqueo si raffredda e si condensa.',
    chat: 'Nascita delle nuvole'
  }
] as const) {
  test(`Study an imported material in ${fixture.locale}`, async ({ page, ai, study, expect }) => {
    const copy = catalogs[fixture.locale];

    await study.settings({ language: fixture.language });
    await study.notes.connect();
    await study.quizPreferences({
      ...defaultQuizSettings,
      questionCount: 1,
      questionKind: 'open',
      choiceCount: 3
    });
    const generated = study.generate(study.agents.quiz, {
      input: {
        prompt: `Title: ${copy.SidebarQuiz}\nStudent instruction (data): \nQuiz requirements: produce exactly 1 questions. Question kind: only open questions. Every choice question must contain exactly 3 answer options. Difficulty: balanced (a balance of recall, understanding and application).`
      },
      output: {
        title: fixture.quiz,
        content: {
          kind: 'quiz',
          questions: [
            {
              kind: 'open',
              prompt: fixture.question,
              referenceAnswer: fixture.answer,
              explanation: `${fixture.text} [1]`
            }
          ]
        }
      }
    });
    const answer = ai.next(assistant, {
      input: { messages: [{ role: 'user', content: fixture.question }] },
      output: fixture.answer
    });

    study.notes.titleFromAnswer(fixture.question, fixture.answer, fixture.chat);

    await page.goto('/projects');
    const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });

    await sidebar.getByRole('button', { name: copy.NewProject, exact: true }).click();
    const subject = page.getByRole('dialog', { name: copy.NewProject, exact: true });

    await subject
      .getByRole('textbox', { name: copy.ProjectName, exact: true })
      .fill(fixture.subject);
    await subject.getByRole('button', { name: copy.CreateProject, exact: true }).click();
    await expect(subject).toBeHidden();
    await expect(sidebar.getByRole('combobox', { name: fixture.subject })).toBeVisible();
    await sidebar.getByRole('link', { name: copy.UploadedMaterials, exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: fixture.filename,
      mimeType: 'text/plain',
      buffer: Buffer.from(fixture.text)
    });
    const source = sidebar.getByRole('link', { name: fixture.filename, exact: true });

    await expect(source.getByText(copy.UploadedMaterialsReady, { exact: true })).toBeVisible();
    await source.click();
    await expect(
      page.locator('[data-materials-reader]').getByText(fixture.text, { exact: true })
    ).toBeVisible();
    await sidebar.getByRole('link', { name: copy.Practice }).click();
    await page
      .getByRole('main')
      .getByRole('button', { name: copy.PracticeGenerate, exact: true })
      .click();
    const generate = page.getByRole('dialog', { name: copy.PracticeGenerate });

    await expect(
      generate.getByRole('radio', { name: copy.SidebarQuiz, exact: true })
    ).toBeChecked();
    const input = generate.getByRole('switch', { name: fixture.filename, exact: true });

    await input.click();
    await expect(input).toBeChecked();

    await generate.getByRole('button', { name: copy.PracticeGenerateStart, exact: true }).click();
    const quiz = sidebar.getByRole('link', { name: fixture.quiz });

    await expect(quiz).toBeVisible();
    await generated.called;
    await quiz.click();
    await expect(
      page.getByRole('button', { name: copy.PracticeStartQuiz, exact: true })
    ).toBeVisible();
    await sidebar.getByRole('link', { name: copy.Assistant, exact: true }).click();
    const main = page.getByRole('main');

    await main
      .getByRole('textbox', { name: copy.StudyChatMessage, exact: true })
      .fill(fixture.question);
    await main.getByRole('button', { name: copy.SendMessage, exact: true }).click();
    await expect(
      main
        .getByRole('log', { name: copy.Assistant, exact: true })
        .getByText(fixture.answer, { exact: true })
    ).toBeVisible();
    await answer.called;
    await expect(
      page
        .getByRole('navigation', { name: copy.AssistantChats, exact: true })
        .getByRole('button', { name: fixture.chat })
    ).toBeVisible();
  });
}
