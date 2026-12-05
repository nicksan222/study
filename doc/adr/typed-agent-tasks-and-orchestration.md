# Typed agent tasks and orchestration

- Status: Accepted
- Date: 2026-12-04

## Decision

Model tasks are injectable `Agent` providers owned by server features. Each
provider declares a stable name, model tier, Zod input schema, localized
instructions and a prompt built from validated input. Structured tasks also
declare an output schema. The shared `AgentRunner` invokes `AiService` from
`@nestjs/ai` using the provider for the user's ChatGPT plan. It applies model
preferences, resource admission, step and retry limits and typed error mapping.

Tools are providers explicitly listed by an agent. `@AgentTool` declares a
validated input and describes when the tool applies, its limits and whether it
can mutate state. Tool context carries the invocation's runtime authority and
abort signal. The owning service checks the concrete operation's scope and
current state before any write. Provider tools are declared capabilities with
feature-specific policy. Tool descriptions and model output cannot grant access
to other resources.

Features compose typed model tasks in ordinary service and workflow code. Keep
deterministic sequencing, validation and acceptance in that code. An agent can
delegate through a tool only where the feature supplies the child invocation and
limits its task, evidence and capabilities. The parent owns the result and
cancellation. Each provider call uses the shared admission policy, and model
work and nested invocations have explicit bounds.

Operations that must outlive a request run in `@nestjs/workflows`. Record
captured inputs and completed steps at workflow boundaries. An interrupted
model loop may run again if its containing step has no recorded result.
Side-effecting operations require replay-safe feature behavior and transactional
publication checks. Follow [Durable background work](durable-background-work.md)
for cancellation, recovery and external attempts with unknown outcomes.

Progress and usage link agent runs, tools and child invocations to workflow
steps. Record bounded previews and omit private input when the feature needs
that protection. Keep credentials and internal deliberation out of progress.
Validate output shape and domain semantics, including evidence and target
versions, before publishing. Report saved results only after the owning
service commits them.

## Rationale

Typed providers let features reuse testable model tasks with predictable input,
output and capabilities. Shared model execution supplies one admission, usage
and failure policy. Feature workflows retain ownership of sequencing and
publication, including the decision to use a model where judgment is needed.

## Accepted tradeoffs

- Declaring and validating capabilities takes additional code at the feature
  boundary.
- Delegation can increase latency, usage and the amount of context that needs
  review. Use it for tasks that benefit from an independently scoped call.
- Captured context can become stale, and a valid structured result can still
  fail the feature's evidence or publication checks.
