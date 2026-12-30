import { Injectable } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { z } from 'zod';

import type { SourceId } from '#api/ids';
import { contentInputKey } from '#api/inputs';
import type { ContentInput } from '#api/inputs';
import { AgentRunner, ContextPreparationService } from '#core/ai';
import type { Agent, ContextOptions } from '#core/ai';
import { MaterialsService } from '#materials';
import { SettingsService } from '#settings';
import { Language } from '#settings/api';
import { SourcesService } from '#sources';

import { shortsStudyContext } from './agents/short-notes.agent.ts';
import { ShortScriptAgent } from './agents/short-script.agent.ts';
import { ShortsPlanAgent } from './agents/shorts-plan.agent.ts';
import type { ShortLanguage, ShortRequest } from './entities/short.entity.ts';
import type { ShortScript, Writing, WritingMaterial } from './shorts.service.types.ts';
import type { PicturedPrompt } from './support/pictured-prompt.ts';
import { ScriptCheck } from './support/script-check.ts';
import { fittingPrompt, isDrawable, numbersOf } from './support/short-picture.ts';
import type { ShortPicture } from './support/short-picture.ts';
import { acceptedTopics } from './support/short-topics.ts';
import { MOST_SCENES } from './support/short-writing.ts';
import type { RejectedScript, ShortTopic } from './support/short-writing.ts';
import { planTask, requestTask, scriptTask } from './support/writing-tasks.ts';

/** A feed of shorts reads pictures again for each video, so a request keeps to this many. */
const MOST_PICTURES = 48;

const inputKeySchema = z.string().min(1);

/** Has Study's writers plan shorts and write their scripts from the chosen material. */
@Injectable()
export class ShortWritingService {
  constructor(
    private readonly materials: MaterialsService,
    private readonly sources: SourcesService,
    private readonly context: ContextPreparationService,
    private readonly agents: AgentRunner,
    private readonly settings: SettingsService
  ) {}

  /** The language Study's writers write in. */
  async language(): Promise<ShortLanguage> {
    return (await this.settings.language()) === Language.ITALIAN ? 'italian' : 'english';
  }

  /** The pictures in the material, in reading order. A picture chosen as material is one too. */
  async pictures(inputs: readonly ContentInput[]): Promise<ShortPicture[]> {
    const pictures: ShortPicture[] = [];

    for (const [id, description] of await this.describedPictures(inputs)) {
      if (pictures.length === MOST_PICTURES) break;

      const source = await this.sources.find({ id });

      if (source && isDrawable(source))
        pictures.push({ id, description, mime: source.mime, bytes: Number(source.sizeBytes) });
    }

    return pictures;
  }

  /**
   * The request with its material, condensed when it is long. Every writer of the request starts
   * from it, so it is prepared once.
   */
  async material(
    request: ShortRequest,
    options: Pick<ContextOptions<string>, 'preflight' | 'steps' | 'run'>
  ): Promise<WritingMaterial> {
    const task = requestTask(request);

    if (!request.inputs.length) return { prompt: task, search: () => [] };

    return this.context.prepare(shortsStudyContext, task, {
      ...options,
      scope: 'shorts-material-v1',
      sources: {
        referenceSchema: inputKeySchema,
        documents: request.inputs.map((input) => ({
          key: contentInputKey(input),
          reference: contentInputKey(input),
          load: async () => this.materials.contentInput(input)
        }))
      }
    });
  }

  async plan(writing: Writing): Promise<ShortTopic[]> {
    const { request, pictures } = writing;
    const shown = fittingPrompt(numbersOf(pictures), pictures);
    const { topics } = await this.write(
      ShortsPlanAgent,
      'plan',
      planTask(request, pictures, shown),
      shown,
      writing
    );

    return acceptedTopics(topics, request, pictures);
  }

  /** A checked script, or the rejected one with what its writer has to change. */
  async script(
    topic: ShortTopic,
    earlier: RejectedScript | undefined,
    writing: Writing
  ): Promise<{ script?: ShortScript; rejected?: RejectedScript }> {
    const { pictures, language } = writing;
    const shown = fittingPrompt(topic.pictures, pictures);
    const written = await this.write(
      ShortScriptAgent,
      'draft',
      scriptTask(topic, pictures, shown, earlier),
      shown,
      writing
    );
    const { script, problems } = new ScriptCheck(topic.pictures, language, MOST_SCENES).script(
      written
    );

    return script ? { script } : { rejected: { ...written, problems } };
  }

  /** What the material says about each of its images, in reading order. */
  private async describedPictures(inputs: readonly ContentInput[]) {
    const found = new Map<SourceId, string>();

    for (const input of inputs) {
      const { name, document } = await this.materials.contentInput(input);

      if (input.kind === 'source') found.set(input.sourceId, name);

      for (const { content } of document.blocks)
        if (content.type === 'image' && !found.has(content.sourceId))
          found.set(content.sourceId, content.alt);
    }

    return found;
  }

  /** The material comes first in every prompt, so a provider can reuse what it already read. */
  private async write<Output>(
    type: Type<Agent<PicturedPrompt, Output>>,
    purpose: 'plan' | 'draft',
    task: string,
    shown: readonly number[],
    { pictures, language, material, run, preflight }: Writing
  ): Promise<Output> {
    const input = {
      prompt: `${material.prompt}\n\nYour task:\n${task}`,
      pictures: await this.shown(shown, pictures)
    };

    await preflight();

    const output = await this.agents.runAgent(this.agents.agent(type), input, {
      ...run,
      purpose,
      language: language === 'italian' ? Language.ITALIAN : Language.ENGLISH,
      maxSteps: 3,
      maxRetries: 0,
      recordInput: false,
      searchSources: material.search
    });

    await preflight();

    return output as Output;
  }

  private async shown(numbers: readonly number[], pictures: readonly ShortPicture[]) {
    return Promise.all(
      numbers.flatMap((number) => {
        const picture = pictures[number - 1];

        return picture ? [this.picture(number, picture.id)] : [];
      })
    );
  }

  private async picture(number: number, id: SourceId) {
    const { source, bytes } = await this.sources.sourceExport({ id });

    return { number, data: new Uint8Array(bytes).toBase64(), mediaType: source.mime };
  }
}
