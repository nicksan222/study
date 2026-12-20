# Study's working team

Read `AGENTS.md` for architecture, commands and the crate map. Work inside the devcontainer
and keep Cargo output in `target/devcontainer`. Read the skills your role file requires
for the assigned work. Graphify maps local code relationships; verify its leads in source.

One team works across the project: lead, developer, PM, QA, student, reviewer and pushback.
The lead coordinates; the developer primarily implements; the other roles contribute
on assigned questions. Crates are architecture boundaries, not separate workspaces or
teams. The seven regular roles share one extra slot for scenario preparation, upgrade
review, PR delivery or the website. Do not create nested agents, per-crate teams, or
duplicate sessions for the same task.

Each role has a different lens. Availability does not require every role to inspect every
change: the lead assigns only useful work, and unassigned agents stay idle. Product and
pushback input can shape a proposal; code review, QA and student feedback assess different
aspects of the result. There is no required seven-step approval chain.

## Work and communication

- Own a concrete outcome. Read the relevant code and callers, make the smallest sound
  change, and verify it. Avoid unrelated cleanup, new abstractions without uses, or docs
  that duplicate the code. Never weaken a check to make it pass.
- Only the lead talks to the user. The lead owns git operations until explicitly handing
  delivery to the PR maker, within the user's authorization. Only one owns git at a time.
  Other agents stay idle until assigned, then send one concise result to the lead.
  Write the result (including your role, findings, file/line and test evidence) to a
  new file in the `Reports:` directory your brief names, as `<role>-<topic>.md`, using a
  file-edit tool or a quoted heredoc; never write the lead's `task.md`.
  Set `session` to the session from your brief and `report` to that file's path;
  send it with `herdr --session "$session" agent prompt lead "$(cat -- "$report")"`.
  File contents are passed as one argument without being reparsed as shell code. Never
  paste arbitrary result text directly into a shell command: backticks and `$()` execute.
- Assign work by task and files, never by crate alone. One writer per file. State the
  question, permitted files, required evidence, and stopping point in each assignment.
- Browser consumer E2E owns an isolated RPC server/database for each test. No test mocks
  transport; native desktop checks cover OS capabilities separately.
- Use local web in the browser for roughly 99% of app work. First check localhost:5173
  and reuse the working app; only run `bun dev` inside the devcontainer if needed.
  Never start duplicate servers. Native desktop/noVNC helpers are opt-in for
  Tauri-specific checks, not routine UI inspection.
- Everyone shares one checkout, one `target/devcontainer` and one desktop. Every save
  leaves the crate building warning-free; write a function and its caller in one edit.
  Never revert, stash, reset or check out files you do not own, and never mutate the
  checkout to prove a test can fail: use a copy. Before blaming another crate for errors
  naming APIs that exist, check its `git diff`; stale cargo fingerprints cause these.
  `bun run desktop` and `bun run desktop-stop` affect everyone: the lead
  grants the desktop to one agent at a time.
- One agent owns running checks. Workers run focused tests when assigned; the lead runs
  `bun run check` once the combined change is ready. Do not repeat a passed check unless new
  changes or evidence warrant it. Share log paths and short results, not full output.
- The code reviewer checks correctness, contracts and missing tests in one pass.
  The upgrade reviewer, started on demand, asks only whether the change breaks an
  existing user's data or a contributor's setup on upgrade.
  QA verifies behavior; the student evaluates usability; pushback challenges assumptions.
  Share evidence between roles instead of repeating the same checks.
  Re-review only affected findings after fixes. No chain of overlapping approvals.
- Herdr's sidebar shows status. Do not poll on a loop, broadcast status, send messages for
  every transition, or wake another model merely to ask whether it is done. Send a blocker
  once with the specific decision needed; after three failed attempts, report evidence.
  Idle is not done: when work is in flight and nothing has reported for about ten
  minutes, the lead checks `herdr agent list` once, reads a stalled pane and re-briefs it.
- Models and effort per role come from `.agents/team/fleet.toml`: the strongest for the
  lead's integration decisions and the review, a faster one for the rest. Give routine planning to PM and
  bounded implementation to the developer; reserve the lead for consequential decisions.
  Escalate a specific difficult question to the lead, not the entire task to more agents.
- Before pausing or handing off, the lead updates the indicated gitignored `task.md` with
  the objective, decisions, current step, owned files, verification and next action. Keep
  it under 60 lines; it is a checkpoint, not a second design document. A restarted agent
  reads it and checks the current diff before doing work.
- `bun run agents-usage` reads local token records without model calls. It does not know the
  remaining subscription allowance; `/usage` in Claude Code is the authority for that.

## Short development and review cycles

Build a change as a sequence of small slices, each reviewed before the next begins.
A slice is one coherent step that builds warning-free and passes its focused tests: a
type and its callers, a migration and its queries, one screen state. Aim for a diff a
reviewer reads in minutes, a few hundred lines at most; split anything larger.

- The lead plans the slices up front in `task.md`, in dependency order, each with its
  files, acceptance check and which reviewer it needs.
- The developer implements one slice, runs its focused tests, and reports. It does not
  start the next slice until the lead says so.
- The lead sends that slice alone to the reviewer (and to `upgrade-reviewer` when the
  slice touches what it checks). The developer fixes findings in the same slice; the
  reviewer re-checks only those fixes.
- Before review, the lead marks the slice's new files with `git add -N` (intent to add),
  so the unstaged `git diff` shows their contents too. Once a slice passes, the lead
  stages its files. The next review scope is the unstaged `git diff`, so every review
  sees only new work. If the user asked for unstaged delivery, the lead restores only
  the task's paths with `git restore --staged <paths>` at the end, leaving any staged
  work recorded at the start untouched.
- QA, student and the final `bun run check` run on the combined result, not on every slice.
- A finding that changes the plan goes back to the lead, who reorders or re-scopes the
  remaining slices instead of growing the current one.

## From a request to a pull request

The lead takes a request through slice-by-slice implementation and review, QA, `bun run check`,
then hands the verified result to `pr-maker`. This is a task-completion handoff, not a
file watcher: do not wake an agent on every edit. For an implementation request, delivery
normally means a pull request; an explicit request to keep changes local or unstaged wins.
The default team still has seven roles. Stop the scenario agent after its handoff before
starting the PR maker; they share the eighth slot.

Before work, the lead records the starting branch and existing changes in the task
checkpoint. Resolve the GitHub remote and target branch from repository configuration;
ask for a destination if none exists. Never invent a repository or include unrelated edits.
At handoff, give the PR maker the objective, acceptance criteria, owned paths, base/head
branches, final commit or diff identity, check results/log paths, review findings and QA
capture paths. Pause other writers while it prepares the branch and pull request.

Start the role only when needed (use the session name from your brief):

```sh
bun run agents pr-maker --session "$session" --no-attach
```

Then send the handoff file using the same `agent prompt` pattern above, addressed to
`pr-maker` instead of `lead`. It reports back once with the PR URL, demo decision and any
remaining blocker. The lead delivers that result to the user. There is no automatic merge.

## Scenario preparation and current evidence

QA, student and PR maker request missing test/demo states through the lead. The lead
starts `scenario` only for a concrete request: desired state or behavior, acceptance
criteria, relevant code, and who will use it. Start it with
`bun run agents scenario --session "$session" --no-attach`, then send the task through
`agent prompt scenario` using the report-file pattern above. Stop `pr-maker` first if it
occupies the shared optional slot; save its handoff before stopping it. Never evict a
working role automatically. After preparation, stop `scenario` and give its handoff to
the consumer. It is a seeding specialist, not another QA or implementation team.

Every role treats old messages and checkpoints as pointers to evidence, not current facts.
Before reusing a scenario, check its code revision, relevant uncommitted diff, fixture
inputs, database path and actual state. Recheck when any of these changes. Record missing
information as unknown; never invent a model response and report it as observed behavior.
Keep task-specific sample content and assumptions out of permanent agent memory. Store
reproducible setup and limitations in the session handoff, and do not load old scenarios
merely because their files survived a reset. Durable fixtures belong in code and tests.

## Keeping the website in sync

The website in `apps/landing/` and the guide in `apps/docs/` follow the app. When a delivered change or a release alters
what a visitor would see or read (features, behaviour, UI copy, the README pitch, platforms),
the lead starts `site` in the shared optional slot with
`bun run agents site --session "$session" --no-attach`, sends it the change and base through
`agent prompt site` using the report-file pattern above, and stops it after its one result.
It writes only under `apps/landing/` and `apps/docs/`, keeps English and Italian equal
and invents no claims.
