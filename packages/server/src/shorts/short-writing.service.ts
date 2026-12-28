import { Injectable } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { z } from 'zod';

import type { SourceId } from '#api/ids';
import { contentInputKey } from '#api/inputs';
import type { ContentInput } from '#api/inputs';
import { AgentRunner, ContextPreparationService } from '#core/ai';
import type { Agent } from '#core/ai';
import type { StepRun } from '#core/workflows';
import { MaterialsService } from '#materials';
import { SettingsService } from '#settings';
import { Language } from '#settings/api';
import { SourcesService } from '#sources';

import type { PicturedPrompt } from './agents/pictured-prompt.ts';
import { shortsStudyContext } from './agents/short-notes.agent.ts';
import { ShortScriptAgent } from './agents/short-script.agent.ts';
import { ShortsPlanAgent } from './agents/shorts-plan.agent.ts';
import type { ShortTopic } from './dto/short-writing.dto.ts';
import type { ShortLanguage, ShortRequest } from './entities/short.entity.ts';
import type { ShortPicture, ShortScript } from './shorts.service.types.ts';
import { ScriptCheck } from './support/script-check.ts';
import { planTask, scriptTask } from './support/writing-tasks.ts';

/** A feed of shorts reads pictures again for each video, so a request keeps to this many. */
const MOST_PICTURES = 48;

/** What one prompt can show a model; the others are described by their text. */
const MOST_SHOWN = 12;

const inputKeySchema = z.string().min(1);

export interface Writing {
  readonly request: ShortRequest;
  readonly pictures: readonly ShortPicture[];
  readonly run: StepRun;
  /** Throws once nobody waits for the result any more. */
  readonly preflight: () => Promise<void>;
}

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
    const found = new Map<SourceId, string>();

    for (const input of inputs) {
      const { name, document } = await this.materials.contentInput(input);

      if (input.kind === 'source') found.set(input.sourceId, name);

      for (const { content } of document.blocks)
        if (content.type === 'image' && !found.has(content.sourceId))
          found.set(content.sourceId, content.alt);
    }

    const pictures: ShortPicture[] = [];

    for (const [id, description] of found)
      if (pictures.length < MOST_PICTURES && (await this.sources.find({ id }))?.kind === 'image')
        pictures.push({ id, description });

    return pictures;
  }

  async plan(writing: Writing): Promise<ShortTopic[]> {
    const { request, pictures } = writing;
    const { topics } = await this.write(
      ShortsPlanAgent,
      'plan',
      planTask(request, pictures),
      pictures.map((_, index) => index + 1),
      writing
    );

    return topics.map((topic) => ({
      ...topic,
      sequence: request.sequence ?? topic.sequence,
      pictures: topic.pictures.filter((number) => pictures[number - 1])
    }));
  }

  /** A checked script, or what its writer has to change. */
  async script(
    topic: ShortTopic,
    problems: string,
    writing: Writing
  ): Promise<{ script?: ShortScript; problems?: string }> {
    const { request, pictures } = writing;
    const written = await this.write(
      ShortScriptAgent,
      'script',
      scriptTask(request, topic, pictures, problems),
      topic.pictures,
      writing
    );

    return new ScriptCheck(pictures.length).script(written);
  }

  private async write<Output>(
    type: Type<Agent<PicturedPrompt, Output>>,
    scope: string,
    task: string,
    shown: readonly number[],
    { request, pictures, run, preflight }: Writing
  ): Promise<Output> {
    const agent = this.agents.agent(type);
    const { prompt, search } = await this.material(request.inputs, task, scope, run, preflight);
    const input = { prompt, pictures: await this.shown(shown.slice(0, MOST_SHOWN), pictures) };

    await preflight();

    const output = await this.agents.runAgent(agent, input, {
      ...run,
      maxSteps: 3,
      maxRetries: 0,
      recordInput: false,
      searchSources: search
    });

    await preflight();

    return output as Output;
  }

  /** The task followed by the material it is about, or on its own when only a topic was given. */
  private async material(
    inputs: readonly ContentInput[],
    task: string,
    scope: string,
    run: StepRun,
    preflight: () => Promise<void>
  ) {
    if (!inputs.length) return { prompt: task, search: () => [] };

    return this.context.prepare(shortsStudyContext, task, {
      scope: `shorts-${scope}-v1`,
      preflight,
      run: { ...run, purpose: 'prepare' },
      sources: {
        referenceSchema: inputKeySchema,
        documents: inputs.map((input) => ({
          key: contentInputKey(input),
          reference: contentInputKey(input),
          load: async () => this.materials.contentInput(input)
        }))
      }
    });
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
