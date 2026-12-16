import { Injectable } from '@nestjs/common';
import { Language } from '@study/server/api';

import { AgentRunner, createEvidenceCatalog } from '#core/ai';
import type { AgentRunOptions } from '#core/ai/agent-runner.service';

import { SettingsService } from '../../settings/settings.service.ts';
import type { ConversionContext } from '../../sources/source-conversion.service.types.ts';
import { SourceConversionService, SourcesService } from '../../sources/sources.service.ts';
import { AssistantRepliesService } from '../assistant/assistant-replies.service.ts';
import type { PublishReplyInput } from '../dto/reply-inputs.dto.ts';
import type { MessageConversion } from '../entities/message-conversion.entity.ts';
import type { RunPreferences } from '../entities/note-context.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import type { ReplySnapshot } from '../entities/reply.entity.ts';
import * as featureErrors from '../errors.ts';
import { selectionReferenceKey } from '../support/selection-reference-key.shared.ts';
import { ReplyAgent } from './agents/reply.agent.ts';
import { RewriteAgent } from './agents/rewrite.agent.ts';
import type { Attachment, Reference } from './note-reply-generation.types.ts';

const replyLanguages = { english: Language.ENGLISH, italian: Language.ITALIAN } as const;

@Injectable()
export class NoteReplyGenerationService {
  constructor(
    private readonly agents: AgentRunner,
    private readonly assistant: AssistantRepliesService,
    private readonly settings: SettingsService,
    private readonly conversion: SourceConversionService,
    private readonly sources: SourcesService
  ) {}

  async generate(
    snapshot: ReplySnapshot,
    mode: NoteMode,
    options: AgentRunOptions,
    verify: () => Promise<void>
  ): Promise<PublishReplyInput> {
    const { requestId } = snapshot;
    const generation = snapshot.generation;
    const prefs = snapshot.context?.preferences;
    const preferences: RunPreferences = {
      ...prefs,
      detail: prefs?.detail ?? (await this.settings.workspacePreferences()).defaultAiDetail
    };
    const language =
      preferences.language === undefined ? undefined : replyLanguages[preferences.language];
    const run = { ...options, language, maxRetries: 0 };

    if (generation?.conversion) {
      const text = await this.convert(snapshot, generation.conversion, {
        generate: async (agent, input) => {
          await verify();

          return this.agents.run(agent, input, run);
        }
      });

      return { requestId, text, citations: [] };
    }

    if (mode === NoteMode.Assistant) {
      const memory = await this.assistant.prepareContext(snapshot, options.signal);

      await verify();
      const text = await this.assistant.reply(snapshot, memory, run);

      return { requestId, text, citations: [] };
    }

    return this.generateWithEvidence(snapshot, preferences, run, verify);
  }

  private async generateWithEvidence(
    snapshot: ReplySnapshot,
    preferences: RunPreferences,
    run: AgentRunOptions,
    verify: () => Promise<void>
  ): Promise<PublishReplyInput> {
    const { requestId, generation } = snapshot;
    const evidence = await this.captureEvidence(snapshot);

    await verify();

    const messages = snapshot.messages.map(({ role, text }) => ({ role, content: text }));
    const agentOptions = { ...run, searchSources: evidence.search, maxSteps: 5 };
    const origin = generation?.origin;
    const text =
      origin !== undefined && origin !== 'answer' && origin !== 'convert'
        ? await this.agents.run(
            RewriteAgent,
            { messages, origin, instruction: generation?.instruction ?? null, preferences },
            agentOptions
          )
        : await this.agents.run(
            ReplyAgent,
            {
              messages: snapshot.context
                ? [
                    ...messages,
                    {
                      role: 'user',
                      content:
                        snapshot.context.instruction +
                        '\nPreferences: ' +
                        JSON.stringify(preferences)
                    }
                  ]
                : messages
            },
            agentOptions
          );
    const citations = evidence
      .citations(text)
      .map(({ reference, marker, blockOrdinal, quote }) => ({
        ...reference,
        marker,
        blockOrdinal,
        quote
      }));

    return { requestId, text, citations };
  }

  private async captureEvidence(snapshot: ReplySnapshot) {
    const evidence = createEvidenceCatalog<Reference>([]);

    for (const input of snapshot.context?.inputs ?? [])
      for (const [index, excerpt] of input.excerpts.entries())
        evidence.addDocument({
          key: `selection:${selectionReferenceKey(input.input)}:${index}`,
          name: input.name,
          reference: {
            input: input.input,
            sourceId: input.input.kind === 'source' ? input.input.sourceId : null,
            selectedRange: { blockId: excerpt.blockId, start: excerpt.start, end: excerpt.end },
            documentId: input.snapshotId
          },
          blocks: [{ text: excerpt.text, blockOrdinal: excerpt.blockOrdinal }]
        });

    for (const part of snapshot.messages.flatMap(({ attachments }) => attachments)) {
      const { sourceId, sourceName, revision, snapshotId } = part;
      const { document } = await this.sources.extraction({ sourceId, revision, snapshotId });

      evidence.addDocument({
        key: `${sourceId}:${revision}:${snapshotId}`,
        name: sourceName,
        reference: {
          input: { kind: 'source', sourceId, revision, snapshotId },
          sourceId,
          documentId: snapshotId
        },
        blocks: document.blocks
      });
    }

    return evidence;
  }

  private async convert(
    snapshot: ReplySnapshot,
    conversion: MessageConversion,
    context: ConversionContext
  ) {
    const strategy = this.conversion.conversionStrategy(conversion.strategyId);
    const target = snapshot.messages.find(
      ({ versionId }) => versionId === conversion.baseVersionId
    );

    if (!target) throw featureErrors.invalidInput('Conversion input is unavailable');

    const parts: string[] = [];

    if (target.text.trim() && strategy.supportedInputs.includes('text'))
      parts.push(
        documentText(
          await this.conversion.convertDocument(
            strategy.id,
            { kind: 'text', text: target.text },
            context
          )
        )
      );

    if (strategy.supportedInputs.includes('pdf'))
      for (const attachment of target.attachments) {
        const part = await this.convertPdf(attachment, strategy.id, context);

        if (part !== undefined) parts.push(part);
      }

    const text = parts.filter((part) => part.trim()).join('\n\n');

    if (!text.trim() || [...text].length > 100_000)
      throw featureErrors.invalidInput('Conversion returned empty or oversized text');

    return text;
  }

  private async convertPdf(attachment: Attachment, strategyId: string, context: ConversionContext) {
    const { sourceId, revision, snapshotId } = attachment;
    const original = await this.sources.exportRevision({ sourceId, revision });

    if (original.mime !== 'application/pdf') return undefined;

    const { document } = await this.sources.extraction({ sourceId, revision, snapshotId });

    return documentText(
      document.meta.provider === strategyId
        ? document
        : await this.conversion.convertDocument(
            strategyId,
            { kind: 'pdf', bytes: original.bytes },
            context
          )
    );
  }
}

function documentText(document: { readonly blocks: readonly { readonly text: string }[] }) {
  return document.blocks.map(({ text }) => text).join('\n\n');
}
