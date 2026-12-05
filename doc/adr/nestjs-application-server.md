# NestJS application server

- Status: Accepted
- Date: 2026-12-04

## Decision

The private server in `apps/server` must be a NestJS application running on Bun.

### Layout

From `apps/server`, run `bun --bun nest generate resource <feature>` to register a
feature module with its parent and add its controller, service, repository and
`errors.ts`.
The resource composes Nest’s module, controller and service schematics with the
local repository schematic. Bind controller methods to procedures in the shared
oRPC contract. The collection also provides `agent`, `tool` and `workflow`.

```
apps/server/
  nest-cli.json
  src/
    main.ts                      process entry
    app.module.ts                imports CoreModule and every feature module
    core/                        shared infrastructure, one module per folder
      core.module.ts             global; re-exports the modules below
      database/  live/  rpc/  outbox/  workflows/  ai/  speech/  errors/
      observability/  backups/
    <feature>/                   one folder per feature
      <feature>.module.ts
      <feature>.controller.ts    implements the feature contract
      <feature>.service.ts       primary service and public feature behavior
      <feature>.repository.ts    Drizzle queries; private to the feature
      errors.ts                 named factories for feature errors
      agents/<name>.agent.ts
      tools/<name>.tool.ts
      workflows/<name>.workflow.ts
      decoders/<name>.decoder.ts
      *.spec.ts                  beside the file under test
      *.controller.e2e-spec.ts   beside the controller, over real transport
  test/
    testing/                     shared Nest fixtures and browser control

packages/contracts/src/<feature>/
  <feature>.contract.ts          oRPC contract: procedures, live queries, policy
  dto/<verb>-<noun>.dto.ts       Zod input schemas
  entities/<noun>.entity.ts      Zod output schemas
```

Features are `auth`, `integrations`, `learning`, `materials`, `notes`, `pages`,
`projects`, `recordings`, `settings`, `sources`, `system`, `themes`, `voice` and
`workflows`.

### Responsibilities

- A controller calls its feature service. Shared transport infrastructure
  validates requests and maps errors.
- Services own the feature's behavior. A controller may call cohesive local
  services directly. Cross-feature calls use explicitly exported providers of
  the owning feature module, usually its primary service. Repositories, agents,
  tools and workflows stay private to their features.
- A repository is the only place a feature touches Drizzle. Domain schema stays
  in `apps/server/src/core/database`.
- An agent is an injectable class that declares its model tier, instructions,
  input schema and an output schema for structured tasks. The shared agent runner
  resolves agents through Nest dependency injection and calls `AiService` from
  `@nestjs/ai`. List injectable tool providers in the agent's `tools` array.
  Nest discovers their `@AgentFunction` methods and runs them through Nest
  interceptors. Add `@ToolGuide` where the model needs Study-specific capability
  descriptions and examples. The provider in `core/ai` uses the user's ChatGPT
  plan. `AiService` owns model calls and the tool loop. The Assistant's workflow
  owns streamed progress and receipts for side effects across reanswers. The
  durable Nest AI loop reports tool errors back to the model, while the Assistant
  ends the reply on its first failed tool.
- A workflow is a `@Workflow` class from `@nestjs/workflows`. Its state lives in
  Drizzle-owned tables in the single SQLite database through the store in
  `core/workflows`. Workflows start from outbox events committed in the same
  transaction as the state change that requests them. Use `WorkflowSchedules`
  for recurring work that must survive a restart and `@nestjs/schedule` for
  process-local timers.

### Contract and transport

- `packages/contracts` is the single typed contract between server and client,
  written with Zod and oRPC. It stays browser-safe and imports nothing from the
  server.
- Every procedure is declared as a query, a mutation or a stream. A query declares the
  dependency scopes it reads; a mutation declares the scopes it changes.
- Every procedure travels over HTTP through oRPC. One server-sent change stream,
  `system.changes`, served by `core/live`, reports the dependency scopes each
  committed change touched. Streaming procedures use the same transport.
- The client reaches the server only through `apps/client/src/lib/api`, which
  exposes the oRPC `client` and the TanStack Query utilities `orpc`. Components
  use `useQuery(orpc.<feature>.<procedure>.queryOptions({ input }))` and
  `useMutation(orpc.<feature>.<procedure>.mutationOptions())`. The change stream
  invalidates the queries that read a changed scope, and every reconnect
  invalidates them all.
- `@Contract` registers feature controllers with Nest. The transport discovers those
  controllers, binds their Zod procedures with `@orpc/nest`, and invokes each handler
  through Nest's execution context. A global account guard reads `@RequiresAccount()`
  metadata and a global interceptor publishes committed mutation hints. The HTTP
  error filter and the RPC error mapper use the same domain error kinds.
- Failures cross the boundary as `StudyError` with an `ErrorKind`.

### Process

`main.ts` requires `STUDY_DATABASE`, listens on a loopback port, prints one line
of JSON containing `url`, and shuts down on stdin end, `SIGINT` or `SIGTERM`. The
desktop host ships the Bun binary, server sources and production dependencies.

## Rationale

NestJS gives every feature the same module, controller, service and provider
shape, generated by one tool, so the location and role of any file is predictable
and feature work stays within its owning module. Constructor injection makes
provider dependencies explicit. Nest AI and Nest Workflows support typed
agent tasks and durable execution. One oRPC contract supplies wire types to both
client and server.

Server specs resolve providers from `Test.createTestingModule()` in
`@nestjs/testing`. Use `DatabaseTestingModule` for an isolated SQLite connection
and `WorkflowTestingModule` when a spec needs the workflow worker or outbox.
Controller e2e specs build a Nest application and exercise the oRPC contract
over HTTP. Use Nest AI's `FakeModel` at the model boundary.

Server logs use Nest's JSON `ConsoleLogger` on stderr. The desktop host reads
the listening address on stdout. Set `STUDY_OBSERVE=1` with `OBSERVE_APP_KEY`
and `OBSERVE_APP_SECRET` to opt in to Nest Observe. The SDK names RPC traces
from procedure definitions and counts workflow lifecycle events by type.
Request headers, bodies and query values are excluded from telemetry. The
local usage history and agent progress are application data stored in SQLite.

## Accepted tradeoffs

- The typed contract depends on oRPC, which is not maintained by the NestJS team.
- The SQLite workflow store shares Study's database transaction with domain
  writes and workflow starts. The outbox retains events after delivery so that
  new subscriptions and new subscription versions can replay them.
- Errors are thrown values checked at runtime rather than tracked in function
  types.
- Bun must support the Express adapter and TypeScript decorator metadata.
