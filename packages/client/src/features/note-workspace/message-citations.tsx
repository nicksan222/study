import { anchorLabel, text } from '@study/localization';
import type { Locale } from '@study/localization';
import type { VersionId, ChatMessage } from '@study/server/api';
import {
  ChatMessageText,
  ChatQuestionAnswer,
  EvidenceReference as EvidenceControl,
  CitationSources,
  ContextMenu,
  ContextMenuPopup,
  ContextMenuTrigger,
  RichNoteContent
} from '@study/ui';
import { useQuery, skipToken } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { CapturedInputLink } from '../source-library';
import { CopySubmenu } from './copy-submenu';

export type MessageCitation = ChatMessage['citations'][number];

const emptyCitations: readonly MessageCitation[] = [];

export function useMessageCitations(message: ChatMessage, versionId?: VersionId) {
  const state = useQuery(
    orpc.notes.messageVersionCitations.queryOptions({
      input: versionId ? { noteId: message.noteId, messageId: message.id, versionId } : skipToken
    })
  );

  return { ...state, items: state.data?.citations ?? emptyCitations };
}

const citationQuote = (citation: MessageCitation) =>
  citation.evidence?.availability === 'available' ? citation.evidence.excerpt : citation.quote;

function EvidenceReference({
  citation,
  inline = false
}: {
  citation: MessageCitation;
  inline?: boolean;
}) {
  const { t, locale } = useI18n();
  const location = citationLocation(locale, citation.anchor);

  return (
    <EvidenceControl
      marker={citation.marker}
      label={t('NoteOpenCitation', { number: citation.marker, source: citation.sourceName })}
      sourceName={inline ? undefined : citation.sourceName}
      closeLabel={t('Close')}

      action={
        citation.input && (
          <CapturedInputLink input={citation.input} name={t('NoteCitationTakeMeThere')} action />
        )
      }
      title={
        citation.input ? (
          <CapturedInputLink input={citation.input} name={citation.sourceName} />
        ) : (
          citation.sourceName
        )
      }
      location={location}
      quote={citationQuote(citation)}
      precision={t(
        citation.precision === 'exact'
          ? 'NoteExactEvidence'
          : citation.precision === 'approximate'
            ? 'NoteApproximateEvidence'
            : 'NoteEvidenceUnavailable'
      )}
    />
  );
}

export function MessageSources({ citations }: { citations: readonly MessageCitation[] }) {
  const { t } = useI18n();

  if (!citations.length) return null;

  return (
    <CitationSources label={t('AnswerSources')}>
      {citations.map((citation) => (
        <ContextMenu key={citation.marker}>
          <ContextMenuTrigger render={<span />} onContextMenu={deferContextMenu}>
            <EvidenceReference citation={citation} />
          </ContextMenuTrigger>
          <ContextMenuPopup>
            <CopySubmenu
              choices={[
                { label: 'ContextCopyQuote', value: citationQuote(citation) },
                { label: 'ContextCopySourceName', value: citation.sourceName }
              ]}
            />
          </ContextMenuPopup>
        </ContextMenu>
      ))}
    </CitationSources>
  );
}

/** Only persisted evidence markers become controls; code and unknown references remain text. */
export function MessageContent({
  message,
  version,
  citations
}: {
  message: ChatMessage;
  version: ChatMessage['versions'][number];
  citations: readonly MessageCitation[];
}) {
  const { t } = useI18n();
  const citationRenderer = useMemo(() => {
    if (!citations.length) return undefined;

    const citationsByMarker = new Map<number, MessageCitation>();

    for (const citation of citations) {
      if (!citationsByMarker.has(citation.marker)) {
        citationsByMarker.set(citation.marker, citation);
      }
    }

    return (value: string) => citationText(value, citationsByMarker);
  }, [citations]);
  const answer = questionAnswerBody(message, version);

  if (answer !== undefined) {
    const original = message.versions.find((item) => item.id === version.basedOn)!;

    return (
      <ChatQuestionAnswer
        label={t('NoteAnswer')}
        question={<NotebookMessageText value={original.text} renderText={citationRenderer} />}
        answer={<RichNoteContent variant="notebook" value={answer} renderText={citationRenderer} />}
      />
    );
  }

  return message.format === 'document' ||
    message.role === 'assistant' ||
    version.origin === 'answer' ||
    version.origin === 'improve' ||
    version.origin === 'summarize' ||
    version.origin === 'instruction' ? (
    <RichNoteContent variant="notebook" value={version.text} renderText={citationRenderer} />
  ) : (
    <NotebookMessageText value={version.text} renderText={citationRenderer} />
  );
}

function NotebookMessageText({
  value,
  renderText
}: {
  value: string;
  renderText?: (value: string) => ReactNode;
}) {
  return (
    <RichNoteContent
      variant="notebook"
      value={value}
      renderText={renderText}
      renderPlainText={() => <ChatMessageText text={value} renderText={renderText} />}
    />
  );
}

function citationLocation(locale: Locale, anchor: MessageCitation['anchor']) {
  switch (anchor.type) {
    case 'authored':
      return undefined;
    case 'time':
      return anchorLabel(locale, { kind: 'time', startMs: anchor.startMs, endMs: anchor.endMs });
    case 'page':
      return anchorLabel(locale, { kind: 'page', page: anchor.page });
    case 'text':
      return anchorLabel(locale, {
        kind: 'text',
        lineStart: anchor.lineStart,
        lineEnd: anchor.lineEnd
      });
    case 'slide':
    case 'paragraph':
      return anchorLabel(locale, { kind: anchor.type, index: anchor.index });
    case 'url':
      return anchorLabel(locale, { kind: 'url', fragment: anchor.fragment });
  }
}

function citationText(value: string, citationsByMarker: ReadonlyMap<number, MessageCitation>) {
  const content: ReactNode[] = [];
  let cursor = 0;

  for (const match of value.matchAll(/\[(\d+)\]/g)) {
    const citation = citationsByMarker.get(Number(match[1]));

    content.push(value.slice(cursor, match.index));
    content.push(
      citation ? <EvidenceReference key={match.index} citation={citation} inline /> : match[0]
    );
    cursor = match.index + match[0].length;
  }

  content.push(value.slice(cursor));

  return content;
}

/** Presents generated Q&A without repeating the question label already in the entry heading. */
function questionAnswerBody(message: ChatMessage, version: ChatMessage['versions'][number]) {
  if (message.role !== 'user' || version.origin !== 'answer') return undefined;

  const original = message.versions.find((item) => item.id === version.basedOn);

  if (!original) return undefined;

  for (const locale of ['english', 'italian'] as const) {
    const prefix = `**${text(locale, 'NoteQuestion')}**\n\n${original.text}\n\n**${text(locale, 'NoteAnswer')}**\n\n`;

    if (version.text.startsWith(prefix)) return version.text.slice(prefix.length);
  }

  return undefined;
}
