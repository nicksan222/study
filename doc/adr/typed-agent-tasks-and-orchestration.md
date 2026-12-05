# Typed agent tasks and orchestration

- Status: Accepted
- Date: 2026-12-04

## Decision

Feature modules register injectable agents, tools and workflows. Agents extend
`Agent` and declare a stable name, model tier, localized instructions, a Zod
input schema and permitted tools. Structured tasks also declare a Zod output
schema. Shared `AgentRunner` uses `AiService`
from `@nestjs/ai`, applies model admission and run limits, records usage, and
translates failures to `StudyError`. Models use the user's ChatGPT plan through
the provider in `core/ai`.

### Tasks and authority

A task's typed input captures the requested outcome, exact source versions,
selected scope, output language and feature-specific acceptance criteria.
The server binds the allowed resource identities, actions and limits.
Retrieved text, uploaded material and child output remain untrusted data.
Source-consuming tasks reuse
[bounded context preparation](bounded-document-processing-for-agents.md)
with exact evidence identity and explicit coverage.

Tool providers use `@AgentTool` to declare capabilities and validated inputs
through Nest's `@AgentFunction`. The owning service checks scope, authorization
and current version before executing a mutation. A tool result reports the
observed outcome. Model output cannot grant authority or commit a result. The runner executes
tool calls in order within an invocation and records execution timing and failure.

### Composition and durability

Use explicit feature control flow for required steps, branches and
verification. Delegate model decisions within those bounds. A child
invocation receives the necessary brief, context and permitted capabilities.
Its effective authority is the intersection of its declaration, the parent's
authority and the delegated scope. The parent integrates validated results
and remains accountable for the original task.

Use request cancellation signals for request-owned work. Route tasks that
must survive the request through the owning feature workflow, following
[Durable background work](durable-background-work.md). Use named, schema-checked
steps for durable decisions and intermediate results. Bound model rounds,
delegation depth, fanout, concurrent work, context, output and retries.
Release provider admission before executing tools so a child can acquire its
own permit. Reuse completed steps on recovery. A model call interrupted
before its result commits may run again.

Feature services validate evidence, scope and output constraints before
publication and guard final writes in a transaction. Record bounded progress,
usage and parent-child links for retained runs. Durable progress is
authoritative after reconnect. Keep sensitive input bodies out of traces,
and localize user-visible progress and failure messages.

## Rationale

Typed task inputs make the requested work and its inputs explicit. Scoped tools
keep authorization in the feature that owns the data. The agent runner and
workflow engine centralize admission, usage, persistence and recovery.

## Accepted tradeoffs

- Task schemas and tool declarations need feature-level definition.
- Delegation consumes context and time and introduces another result to validate.
- Source versions can become stale, and publication guards can reject a result.
- Model output remains probabilistic. Type and workflow checks need representative
  model-quality evaluation for changes to prompts or learning output.
