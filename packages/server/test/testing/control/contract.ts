/** @file The test-only control surface of a launched test application, and the peer protocol it calls back on. */
import { oc, type } from '@orpc/contract';
import {
  appSettingsSchema,
  contentInputSchema,
  documentSchema,
  errorKindSchema,
  executionIdSchema,
  materialGenerationInputSchema,
  materialVersionIdSchema,
  noteIdSchema,
  projectIdSchema,
  quizSettingsSchema,
  usageRecordSchema
} from '@study/server/api';
import type {
  AppSettings,
  ContentInput,
  ExecutionsPage,
  MaterialCitationPage,
  MaterialGeneration,
  MaterialGenerationSnapshot,
  MaterialVersionDetailDto,
  Note,
  Page,
  PageVersion,
  Project,
  materialStudyNotesSchema
} from '@study/server/api';
import { z } from 'zod';

const requestIdSchema = z.object({ requestId: z.string() });

const faultSchema = z.object({ fault: z.number().int() });

type StudyNotes = z.output<typeof materialStudyNotesSchema>;

/** One model call of the material context preparation, with the notes it answers. */
export interface ContextCall {
  readonly input: { readonly prompt: string };
  readonly output: StudyNotes;
}

export const controlContract = {
  clock: {
    /** Moves the application clock; negative values rewind it. */
    adjust: oc.input(z.object({ millis: z.number().int() })).output(z.void()),
    /** Advances to a parked workflow’s next deadline, once that deadline is committed. */
    advanceToWake: oc.input(z.object({ id: executionIdSchema })).output(z.boolean()),
    /** Advances scheduled retries of one run until it terminates. */
    finishRetries: oc.input(z.object({ id: executionIdSchema })).output(z.void())
  },
  account: {
    /** Saves account credentials as a completed sign-in would, or as one that has since expired. */
    connect: oc
      .input(
        z.object({
          subject: z.string(),
          clientId: z.string(),
          refreshToken: z.string(),
          /** False is a ChatGPT sign-in that left plan use off. */
          sharing: z.boolean().default(true),
          modelGrant: z
            .object({
              provider: z.enum(['huggingface', 'openrouter-signin']),
              accessToken: z.string(),
              expiresAt: z.number().nullable()
            })
            .optional()
        })
      )
      .output(z.void())
  },
  faults: {
    /** Reading the row of `table` whose `id` matches fails until released. */
    failRowReads: oc
      .input(z.object({ table: z.enum(['notes', 'projects']), id: z.bigint() }))
      .output(faultSchema),
    /** Saving workspace preferences fails until released. */
    rejectWorkspacePreferenceWrites: oc.output(faultSchema),
    release: oc.input(faultSchema).output(z.void())
  },
  workers: {
    /** Durable work stays queued until resumed. */
    pause: oc,
    resume: oc
  },
  notes: {
    /** A named notebook, so automatic notebook naming never runs. */
    notebook: oc
      .input(z.object({ title: z.string() }))
      .output(type<{ note: Note; project: Project }>()),
    /** The prompt the page transform agent receives for study notes of one note. */
    studyNotesInput: oc
      .input(
        z.object({
          noteId: noteIdSchema,
          projectId: projectIdSchema,
          title: z.string(),
          instruction: z.string()
        })
      )
      .output(type<{ prompt: string }>())
  },
  materials: {
    /** A titled notebook whose note is saved as a page of study notes. */
    fixture: oc.input(z.object({ text: z.string() })).output(
      type<{
        project: Project;
        note: Note;
        page: Page & { version: PageVersion };
        input: Extract<ContentInput, { kind: 'page' }>;
      }>()
    ),
    request: oc
      .input(requestIdSchema.extend({ request: materialGenerationInputSchema }))
      .output(type<MaterialGeneration>()),
    snapshot: oc.input(requestIdSchema).output(type<MaterialGenerationSnapshot>()),
    executions: oc.input(requestIdSchema).output(type<ExecutionsPage>()),
    published: oc.input(requestIdSchema).output(type<MaterialVersionDetailDto>()),
    citations: oc
      .input(z.object({ id: materialVersionIdSchema }))
      .output(type<MaterialCitationPage>()),
    active: oc
      .input(z.object({ projectId: projectIdSchema }))
      .output(type<MaterialGenerationSnapshot[]>()),
    /** The context preparation calls a generation over one complete page makes, at one stage. */
    contextInputs: oc
      .input(
        z.object({
          reference: contentInputSchema,
          name: z.string(),
          document: documentSchema,
          title: z.string(),
          stage: z.enum(['plan', 'candidate'])
        })
      )
      .output(type<{ maps: ContextCall[]; reduce: ContextCall }>())
  },
  settings: {
    app: oc.input(appSettingsSchema.partial()).output(type<AppSettings>()),
    quiz: oc.input(quizSettingsSchema)
  },
  usage: {
    /** Provider accounting arrives only from live model calls, so reports need recorded rows. */
    record: oc.input(z.array(usageRecordSchema))
  }
};

export type ControlContract = typeof controlContract;

/** Options a launched test application starts from. */
export const launchOptionsSchema = z.object({
  /** Where model, speech and outbound HTTP calls are answered. */
  peer: z.url(),
  databasePath: z.string().min(1),
  port: z.number().int().min(0).max(65535).optional(),
  controlPort: z.number().int().min(0).max(65535).optional(),
  wallTime: z.number(),
  modelUpdateNotices: z.boolean(),
  /** Model and tool calls go to the peer; otherwise they use the configured models. */
  ai: z.boolean(),
  voice: z
    .object({
      assets: z.array(
        z.object({ filename: z.string(), url: z.url(), size: z.number(), sha256: z.string() })
      )
    })
    .optional(),
  /** Shorts are read by a scripted voice, once the journey has installed it. */
  narrator: z.boolean()
});

export type LaunchOptions = z.infer<typeof launchOptionsSchema>;

/** The line a launched application prints once both of its listeners accept requests. */
export const launchedSchema = z.object({ url: z.url(), control: z.url() });

/** A failure crossing the peer boundary keeps its public kind. */
export const peerFailureSchema = z.object({
  error: z.object({ kind: errorKindSchema.optional(), message: z.string() })
});

export type PeerFailure = z.infer<typeof peerFailureSchema>;

const json = z.json();

export const peerPaths = {
  model: '/ai/model',
  generate: '/ai/generate',
  tool: '/ai/tool',
  speech: '/speech',
  fetch: '/fetch'
} as const;

/** The outbound request a forwarded `/fetch` call stands for. */
export const fetchTargetHeader = 'x-study-fetch-target';

export const peerModelRequestSchema = z.object({
  invocation: z.string(),
  id: z.string().optional(),
  input: json
});

export const peerGenerateRequestSchema = z.object({
  invocation: z.string(),
  /** Whether a tool result is already in the prompt. */
  answered: z.boolean()
});

export const peerToolRequestSchema = z.object({ id: z.string().optional(), input: json });

/** The tool reply: run the real tool, or use the scripted value. */
export const peerToolReplySchema = z.union([
  z.object({ run: z.literal(true) }),
  z.object({ value: json })
]);

export const peerSpeechRequestSchema = z.object({
  samples: z.array(z.number()),
  modelPath: z.string(),
  vadPath: z.string(),
  filterSilence: z.boolean(),
  denoise: z.boolean().optional()
});

export type PeerSpeechRequest = z.infer<typeof peerSpeechRequestSchema>;

export const peerSpeechReplySchema = z.object({ text: z.string() });
