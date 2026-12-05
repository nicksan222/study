import { Injectable } from '@nestjs/common';
import { anchorSchema, materialKindSchema, NoteMode } from '@study/contracts';
import type {
  Anchor,
  BackupScope,
  ChunkId,
  MaterialId,
  MaterialVersionId,
  MessageId,
  NoteId,
  PageId,
  ProjectId,
  QuizQuestionId,
  SearchHit,
  SearchKind,
  SourceId
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';
import * as schema from '../core/database/index.ts';
import { eq, sql } from '../core/database/index.ts';
import type { SQL } from '../core/database/index.ts';

/** What a full-text match points at, before it is presented with its current title. */
type Target =
  | { type: 'project'; id: ProjectId }
  | { type: 'note'; id: NoteId }
  | { type: 'source'; id: SourceId }
  | { type: 'message'; id: MessageId; noteId: NoteId }
  | { type: 'passage'; id: ChunkId; sourceId: SourceId; anchor: Anchor }
  | { type: 'page'; id: PageId }
  | { type: 'material'; id: MaterialId }
  | { type: 'question'; id: QuizQuestionId };

type Match = { target: Target; text: string; rank: number };

export type SearchQuery = {
  readonly query: string;
  readonly kinds: readonly SearchKind[];
  readonly project: ProjectId | null;
  readonly limit: number;
};

type Row = Record<string, unknown>;

const catalogKinds: readonly SearchKind[] = ['project', 'note', 'source', 'material', 'question'];

// Shared by the search and presentation queries, with m for materials and v for versions.
const visibleMaterial = sql`m.archived_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM material_deletion_members d WHERE d.material_id = m.id)`;

const latestPublishedMaterialVersion = sql`v.status = 'published' AND v.number = (
  SELECT max(latest.number) FROM material_versions latest
  WHERE latest.material_id = m.id AND latest.status = 'published'
)`;

const retainedMaterialVersion = sql`NOT EXISTS (
  SELECT 1 FROM material_history_members h WHERE h.version_id = v.id
)`;

function catalogProjectScope(project: ProjectId | null): SQL {
  return sql`(${project} IS NULL OR
    (kind = 'material' AND EXISTS (
      SELECT 1 FROM project_materials pm
      WHERE pm.material_id = CAST(target_id AS INTEGER) AND pm.project_id = ${project}
    )) OR
    (kind = 'question' AND EXISTS (
      SELECT 1 FROM project_materials pm
      JOIN material_versions v ON v.material_id = pm.material_id
      JOIN material_quiz_questions q ON q.version_id = v.id
      WHERE q.id = CAST(target_id AS INTEGER) AND pm.project_id = ${project}
    )) OR
    (kind = 'note' AND EXISTS (
      SELECT 1 FROM project_notes ps
      WHERE ps.note_id = CAST(target_id AS INTEGER) AND ps.project_id = ${project}
    )) OR
    (kind NOT IN ('material', 'question', 'note') AND CAST(project_id AS INTEGER) = ${project})
  )`;
}

function id(value: unknown): bigint {
  return BigInt(value as string | number | bigint);
}

function catalogTarget(kind: unknown, value: bigint): Target | undefined {
  switch (kind) {
    case 'project':
      return { type: 'project', id: value as ProjectId };
    case 'note':
      return { type: 'note', id: value as NoteId };
    case 'source':
      return { type: 'source', id: value as SourceId };
    case 'material':
      return { type: 'material', id: value as MaterialId };
    case 'question':
      return { type: 'question', id: value as QuizQuestionId };
    default:
      return undefined;
  }
}

/** A note's title and its messages open the same note, so only its best-ranked match is kept. */
function firstPerNote() {
  const seen = new Set<NoteId>();

  return ({ target }: Match) => {
    const note =
      target.type === 'note' ? target.id : target.type === 'message' ? target.noteId : undefined;

    if (note === undefined) return true;

    if (seen.has(note)) return false;

    seen.add(note);

    return true;
  };
}

/** Application-wide reads: health, backup scope and bounded full-text search across features. */
@Injectable()
export class SystemRepository {
  ping(tx: Transaction): void {
    tx.orm.select().from(schema.projects).limit(1).all();
  }

  backupScope(tx: Transaction): BackupScope {
    const count = (query: SQL) => Number(tx.orm.get<{ n: bigint }>(query)?.n ?? 0);

    return {
      materials: count(sql`SELECT count(*) n FROM materials`),
      versions: count(sql`SELECT count(*) n FROM material_versions`),
      pages: count(sql`SELECT count(*) n FROM pages`),
      pageVersions: count(sql`SELECT count(*) n FROM page_versions`),
      extractions: count(sql`SELECT count(*) n FROM source_extraction_revisions`),
      pageRetirements: count(sql`SELECT count(*) n FROM page_retirements`),
      sources: count(sql`SELECT count(*) n FROM sources`),
      collections: count(sql`SELECT count(*) n FROM projects`),
      notes: count(sql`SELECT count(*) n FROM notes`),
      annotations: count(sql`SELECT count(*) n FROM page_annotations`),
      quizAttempts: count(sql`SELECT count(*) n FROM material_quiz_attempts`),
      cardReviews: count(sql`SELECT count(*) n FROM material_card_reviews`),
      practiceSlots: count(sql`SELECT count(*) n FROM learning_practice_slots`),
      tombstones: count(
        sql`SELECT (SELECT count(*) FROM material_deletions) + (SELECT count(*) FROM note_deletions) + (SELECT count(*) FROM page_deletions) n`
      ),
      historyPrunes: count(sql`SELECT count(*) n FROM material_history_prunes`),
      prunedVersions: count(sql`SELECT count(*) n FROM material_history_members`)
    };
  }

  /** Matches every token as a prefix, best first, each presented with its current record. */
  search(tx: Transaction, input: SearchQuery): SearchHit[] {
    const tokens = input.query.match(/[\p{L}\p{N}_]+/gu);

    if (!tokens?.length) return [];

    const expression = tokens.map((token) => `"${token.replaceAll('"', '""')}"*`).join(' AND ');
    const matches = [
      ...this.passages(tx, expression, input),
      ...this.messages(tx, expression, input),
      ...this.catalog(tx, expression, input)
    ];

    matches.push(...this.names(tx, input, matches), ...this.pages(tx, tokens, input));

    return matches
      .sort((a, b) => a.rank - b.rank)
      .filter(firstPerNote())
      .slice(0, input.limit)
      .flatMap((match) => this.present(tx, match));
  }

  private passages(tx: Transaction, expression: string, input: SearchQuery): Match[] {
    if (!input.kinds.includes('passage')) return [];

    return tx.orm
      .all<Row>(
        sql`SELECT c.id,c.anchor,c.text,d.source_id,bm25(chunks_fts) AS rank FROM chunks_fts JOIN chunks c ON c.id=chunks_fts.rowid JOIN content_snapshots d ON d.id=c.document_id JOIN sources s ON s.id=d.source_id WHERE chunks_fts MATCH ${expression} AND d.id=(SELECT published.document_id FROM source_processing published WHERE published.source_id=d.source_id) AND (${input.project} IS NULL OR s.project_id=${input.project}) ORDER BY rank LIMIT ${input.limit}`
      )
      .map((row) => ({
        target: {
          type: 'passage',
          id: id(row.id) as ChunkId,
          sourceId: id(row.source_id) as SourceId,
          anchor: anchorSchema.parse(JSON.parse(row.anchor as string))
        },
        text: row.text as string,
        rank: row.rank as number
      }));
  }

  private messages(tx: Transaction, expression: string, input: SearchQuery): Match[] {
    if (!input.kinds.includes('message')) return [];

    return tx.orm
      .all<Row>(
        sql`SELECT id,note_id,text,rank FROM (SELECT *,row_number() OVER (PARTITION BY note_id ORDER BY rank,id) AS place FROM (SELECT m.id,m.note_id,v.text,bm25(message_fts) AS rank FROM message_fts JOIN message_versions v ON v.id=message_fts.rowid JOIN messages m ON m.active_version_id=v.id JOIN notes s ON s.id=m.note_id WHERE message_fts MATCH ${expression} AND s.mode = ${NoteMode.Notebook} AND (${input.project} IS NULL OR EXISTS(SELECT 1 FROM project_notes ps WHERE ps.note_id=s.id AND ps.project_id=${input.project})))) WHERE place=1 ORDER BY rank,id LIMIT ${input.limit}`
      )
      .map((row) => ({
        target: {
          type: 'message',
          id: id(row.id) as MessageId,
          noteId: id(row.note_id) as NoteId
        },
        text: row.text as string,
        rank: row.rank as number
      }));
  }

  private catalog(tx: Transaction, expression: string, input: SearchQuery): Match[] {
    const kinds = input.kinds.filter((kind) => catalogKinds.includes(kind));

    if (!kinds.length) return [];

    const kindsToSearch = sql.join(
      kinds.map((kind) => sql`${kind}`),
      sql`, `
    );
    const visibleNotebook = sql`(kind != 'note' OR EXISTS (
      SELECT 1 FROM notes s WHERE s.id = CAST(target_id AS INTEGER) AND s.mode = ${NoteMode.Notebook}
    ))`;
    const matchingMaterial = sql`(catalog_fts.kind = 'material' AND m.id = CAST(target_id AS INTEGER)
      OR catalog_fts.kind = 'question' AND EXISTS (
        SELECT 1 FROM material_quiz_questions q
        WHERE q.version_id = v.id AND q.id = CAST(target_id AS INTEGER)
      ))`;
    const visibleMaterialMatch = sql`(kind NOT IN ('material', 'question') OR EXISTS (
      SELECT 1 FROM materials m WHERE ${visibleMaterial} AND EXISTS (
        SELECT 1 FROM material_versions v
        WHERE v.material_id = m.id AND ${latestPublishedMaterialVersion}
          AND ${retainedMaterialVersion} AND ${matchingMaterial}
      )
    ))`;

    return tx.orm
      .all<Row>(sql`
        SELECT kind, target_id, text, bm25(catalog_fts) AS rank
        FROM catalog_fts
        WHERE catalog_fts MATCH ${expression} AND kind IN (${kindsToSearch})
          AND ${visibleNotebook} AND ${visibleMaterialMatch} AND ${catalogProjectScope(input.project)}
        ORDER BY rank, kind, CAST(target_id AS INTEGER)
        LIMIT ${input.limit}
      `)
      .flatMap((row) => {
        const target = catalogTarget(row.kind, id(row.target_id));

        return target ? [{ target, text: row.text as string, rank: row.rank as number }] : [];
      });
  }

  /** Projects, notes and sources whose name contains the query, unless already matched. */
  private names(tx: Transaction, input: SearchQuery, matched: readonly Match[]): Match[] {
    const pattern = `%${input.query.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
    const found: Match[] = [];

    for (const kind of ['project', 'note', 'source'] as const) {
      if (!input.kinds.includes(kind)) continue;

      for (const row of this.named(tx, kind, pattern, input)) {
        const target = catalogTarget(kind, row.id);

        if (!target || matched.some((hit) => hit.target.type === kind && hit.target.id === row.id))
          continue;

        found.push({ target, text: row.text, rank: 0 });
      }
    }

    return found;
  }

  private named(
    tx: Transaction,
    kind: 'project' | 'note' | 'source',
    pattern: string,
    { project, limit }: SearchQuery
  ): { id: bigint; text: string }[] {
    const notebook = sql`${schema.notes.mode} = ${NoteMode.Notebook}`;
    const inProject = (scope: SQL) => sql`(${project} IS NULL OR ${scope})`;
    const like = (label: SQL | typeof schema.notes.title) =>
      sql`${label} LIKE ${pattern} ESCAPE ${'\\'}`;

    if (kind === 'project')
      return tx.orm
        .select({ id: schema.projects.id, text: schema.projects.name })
        .from(schema.projects)
        .where(
          sql`${like(sql`${schema.projects.name}`)} AND ${inProject(sql`${schema.projects.id}=${project}`)}`
        )
        .limit(limit)
        .all();

    if (kind === 'note')
      return tx.orm
        .select({ id: schema.notes.id, text: schema.notes.title })
        .from(schema.notes)
        .where(
          sql`${like(schema.notes.title)} AND ${notebook} AND ${inProject(
            sql`EXISTS (SELECT 1 FROM project_notes ps WHERE ps.note_id = ${schema.notes.id} AND ps.project_id = ${project})`
          )}`
        )
        .limit(limit)
        .all();

    return tx.orm
      .select({ id: schema.sources.id, text: schema.sources.name })
      .from(schema.sources)
      .where(
        sql`${like(sql`${schema.sources.name}`)} AND ${inProject(sql`${schema.sources.project_id}=${project}`)}`
      )
      .limit(limit)
      .all();
  }

  /** Published pages whose title, description or body contains every token. */
  private pages(tx: Transaction, tokens: readonly string[], input: SearchQuery): Match[] {
    if (!input.kinds.includes('page')) return [];

    const project = input.project;
    const body = sql`coalesce((SELECT group_concat(b.text,char(10)) FROM blocks b WHERE b.document_id=v.content_snapshot_id),'')`;
    const searchable = sql`d.title || char(10) || coalesce(d.description,'') || char(10) || ${body}`;
    const latestPublishedPage = sql`v.page_id = d.id AND v.status = 'published' AND v.number = (
      SELECT max(h.number) FROM page_versions h WHERE h.page_id = d.id AND h.status = 'published'
    )`;
    const visiblePage = sql`d.archived_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM page_deletions x WHERE x.page_id = d.id)
      AND NOT EXISTS (SELECT 1 FROM page_retirements x WHERE x.version_id = v.id)`;
    const inProject = sql`(${project} IS NULL OR EXISTS (
      SELECT 1 FROM project_pages p WHERE p.page_id = d.id AND p.project_id = ${project}
    ))`;
    const hasEveryToken = sql.join(
      tokens.map((token) => sql`instr(lower(${searchable}), lower(${token})) > 0`),
      sql` AND `
    );

    return tx.orm
      .all<Row>(sql`
        SELECT d.id, substr(${searchable}, 1, 400) AS text
        FROM pages d
        JOIN page_versions v ON ${latestPublishedPage}
        WHERE ${visiblePage} AND ${inProject} AND ${hasEveryToken}
        ORDER BY d.updated_at DESC, d.id DESC
        LIMIT ${input.limit}
      `)
      .map((row) => ({
        target: { type: 'page', id: id(row.id) as PageId },
        text: row.text as string,
        rank: 0
      }));
  }

  private present(tx: Transaction, { target, text }: Match): SearchHit[] {
    switch (target.type) {
      case 'project':
        return this.presentProject(tx, target.id);
      case 'note':
      case 'message':
        return this.presentNote(tx, target, text);
      case 'source':
      case 'passage':
        return this.presentSource(tx, target, text);
      case 'page':
        return this.presentPage(tx, target.id, text);
      case 'material':
      case 'question':
        return this.presentMaterial(tx, target, text);
    }
  }

  private presentProject(tx: Transaction, projectId: ProjectId): SearchHit[] {
    const project = tx.orm
      .select()
      .from(schema.projects)
      .where(eq(schema.projects.id, projectId))
      .get();

    return project
      ? [
          {
            kind: 'project',
            title: project.name,
            at: project.updated_at,
            target: { type: 'project', id: project.id }
          }
        ]
      : [];
  }

  private presentNote(
    tx: Transaction,
    target: Extract<Target, { type: 'note' | 'message' }>,
    text: string
  ): SearchHit[] {
    const message =
      target.type === 'message'
        ? tx.orm.select().from(schema.messages).where(eq(schema.messages.id, target.id)).get()
        : undefined;
    const noteId = target.type === 'note' ? target.id : message?.note_id;
    const note =
      noteId === undefined
        ? undefined
        : tx.orm.select().from(schema.notes).where(eq(schema.notes.id, noteId)).get();

    return note
      ? [
          {
            kind: message ? 'message' : 'note',
            title: note.title,
            excerpt: text,
            at: message?.created_at ?? note.updated_at,
            target: { type: 'note', noteId: note.id }
          }
        ]
      : [];
  }

  private presentSource(
    tx: Transaction,
    target: Extract<Target, { type: 'source' | 'passage' }>,
    text: string
  ): SearchHit[] {
    const sourceId = target.type === 'source' ? target.id : target.sourceId;
    const source = tx.orm
      .select()
      .from(schema.sources)
      .where(eq(schema.sources.id, sourceId))
      .get();

    if (!source) return [];

    const project =
      source.project_id === null
        ? undefined
        : tx.orm
            .select()
            .from(schema.projects)
            .where(eq(schema.projects.id, source.project_id))
            .get();

    return [
      {
        kind: 'source',
        title: source.name,
        context: project?.name,
        excerpt: text,
        fileKind: source.kind,
        at: source.created_at,
        target: {
          type: 'source',
          sourceId: source.id,
          anchor: target.type === 'passage' ? target.anchor : undefined
        }
      }
    ];
  }

  private presentPage(tx: Transaction, pageId: PageId, text: string): SearchHit[] {
    const page = tx.orm.select().from(schema.pages).where(eq(schema.pages.id, pageId)).get();

    return page
      ? [
          {
            kind: 'page',
            title: page.title,
            excerpt: text,
            at: page.updated_at,
            target: { type: 'page', pageId: page.id }
          }
        ]
      : [];
  }

  private presentMaterial(
    tx: Transaction,
    target: Extract<Target, { type: 'material' | 'question' }>,
    text: string
  ): SearchHit[] {
    const targetMatches = sql`((${target.type} = 'material' AND m.id = ${target.id})
      OR (${target.type} = 'question' AND q.id = ${target.id}))`;
    const row = tx.orm.get<Row>(sql`
      SELECT m.id AS material_id, m.kind AS material_kind, m.title, m.updated_at,
             v.id AS version_id, q.id AS question_id
      FROM materials m
      JOIN material_versions v ON v.material_id = m.id AND ${latestPublishedMaterialVersion}
      LEFT JOIN material_quiz_questions q ON q.version_id = v.id
      WHERE ${visibleMaterial} AND ${retainedMaterialVersion} AND ${targetMatches}
      LIMIT 1
    `);

    if (!row) return [];

    const materialId = id(row.material_id) as MaterialId;
    const versionId = id(row.version_id) as MaterialVersionId;

    return [
      {
        kind: target.type,
        title: row.title as string,
        excerpt: text,
        at: id(row.updated_at),
        target:
          target.type === 'material'
            ? {
                type: 'material',
                materialId,
                versionId,
                materialKind: materialKindSchema.parse(row.material_kind)
              }
            : { type: 'question', materialId, versionId, questionId: target.id }
      }
    ];
  }
}
