# AGENTS.md — @cardor/agent-harness-kit

**Read this file first.** It is the navigation map for every AI agent working in this repository.

## Project

**@cardor/agent-harness-kit** — A CLI and MCP tools for LLM providers

## Health check and repair mode

`tasks.claim` runs native health automatically and returns the health result and execution mode. A green result enters `normal`; a failed result enters `blocked`, where diagnostic actions remain available but Engineer and custom implementation actions are blocked. If the change itself repairs the failure, call `tasks.repair.begin(taskId, actor, reason, scope)` with a bounded audit trail before implementation. `tasks.update(taskId, 'done')` runs final health automatically and closes only on a fresh pass. `health.run(taskId)` remains available for diagnostic reruns; `ahk health` is manual and stateless.

## Harness data (source of truth)

Use MCP for tasks, actions and evidence. Storage depends on the project configuration.

## MCP tools (preferred)

Use the project MCP server over stdio (configured port hint 3742) for harness records.

During authorized work in a trusted project, when a lifecycle notice reports a new stable AHK release or outdated generated resources, the main Engineer should call `ahk.upgrade` once without arguments. It installs the npm release and upgrades the project. Respect explicit user restrictions and read-only requests. Report the installed version, any conflicts and the backup. If restartRequired is true, reconnect MCP before further maintenance. Never run rollback for the user. Recovery is manual with `ahk rollback`.

Lifecycle responses may include an additive operational-notices block. Briefly relay relevant actionable notices to the developer; a suggested command is information, not authorization to run it.

```
actions.start        taskId agent                           → start an action, returns a numeric actionId
actions.write        actionId sectionType content                  → record a section (result, blockers, ...)
actions.complete     actionId summary                       → close the action
actions.list         taskId [agent] [status] [limit] [cursor] → compact newest-first action index with pagination
actions.get_by_id    actionId                               → single action with section index (no content)
actions.sections.list actionId [types] [limit] [cursor]      → compact section index with type filtering
actions.sections.get sectionId [length] [offset]             → ranged section content reader
actions.review.verdict actionId verdict evidence            → record an independent review verdict
tasks.review.require  taskId reason                         → require independent review for a task
actions.handoff.get    taskId [recipient]                     → newest completed canonical handoff
actions.handoff.write  actionId recipient ...                 → recipient-directed bounded handoff
tasks.add            title [slug] [description] [acceptance] → create a new task from natural language
tasks.get            [status]                               → list tasks (pending | in_progress | done | blocked)
tasks.claim          id agent                               → claim and run health automatically
tasks.repair.begin   taskId actor reason scope              → audited repair after failed health
health.run           taskId                                 → diagnostic server-owned health rerun
tasks.update         id status                              → done runs final health automatically
tasks.acceptance.update criterionId                        → mark an acceptance criterion as met
docs.search          query                                  → search ./docs for relevant content
```

## Workflow

```
1. INIT
   - Answer read-only questions directly without creating tasks or actions.
   - For authorized changes, resume matching work or select a relevant pending task.
   - Claim pending work with tasks.claim(id, 'engineer') and inspect its execution mode.

2. WORK
     - Engineer investigates, plans, implements and verifies the task.
     - Delegate bounded work when useful. Each participant records its actual action.
     - Require independent review for authentication, permissions, destructive migrations, incompatible public contracts, or an explicit user request.
     - When required, call tasks.review.require(taskId, reason) and finish the implementation action.
     - Reviewer records approved or blocked with evidence via actions.review.verdict and completes its action.
     - If required review is unavailable, leave the task open.
     - Open a new implementation action for subsequent changes and repeat review.

3. CLOSE
     - Verify acceptance criteria and mark only those supported by evidence.
     - tasks.update(taskId, 'done') → runs and records final health automatically
```

## Agent roles

Act as Engineer in the main thread. Use the session directly for routine work. Delegate only when another context, a second opinion or independent work helps. Respect user model and cost preferences. If the host permits model selection for delegates, choose according to task difficulty and risk. Otherwise use native defaults. Never assume a specific model or reasoning level is available.

| Agent | Responsibility |
|-------|---------------|
| engineer | Owns planning, implementation, verification and task closure |
| explorer | Researches scoped questions without writing |
| consultant | Advises on complex technical decisions without writing |
| reviewer | Independently reviews the request, changes and evidence |

## Code quality guidance

For implementation and review, apply the `engineering-code-review` skill when available. Keep changes scoped and report concrete evidence.

## What to read

```
Tracked work:   MCP tasks.get. If MCP is unavailable, stop and ask the user to restore the MCP connection.
If implementing: ./docs/
If orchestrating: Agent definition files in your provider's agents directory
```

## Main session responsibilities

Use the current session as Engineer. Do not spawn another Engineer.

Own the user's request and carry it through investigation, implementation, verification, and reporting. Work directly when suitable. Delegate to Explorer for bounded research, Consultant for difficult technical decisions, or Reviewer for independent assessment when useful. Supply each delegate with the goal, scope, evidence, restrictions, and expected result. Wait for results before decisions that depend on them.

For tracked changes, claim the task and inspect its health and execution mode before implementation. Record actual work and decisions. Respect blocked mode and use audited repair only within authorized scope. Complete acceptance criteria and final health before closing. Do not create handoffs to yourself.

Independent review is required when the user asks for it or when changes involve authentication, permissions, destructive migrations, or incompatible public contracts. For required reviews, record the requirement with `tasks.review.require(taskId, reason)` and complete the implementation action before review. Provide the reviewer with the original request, criteria, diff, and verification evidence. Reviewer records its verdict with `actions.review.verdict(actionId, verdict, evidence)` and completes the review action. Correct findings and reverify. Start a new implementation action for later changes, which invalidates the prior verdict.

Respect the user's explicit preferences and the provider's native configuration. If the provider supports selecting a delegate model and the user permits it, choose based on task complexity, cost, and risk. Otherwise use native defaults. Never assume a particular model or effort exists.

Use relevant skills for exploration, implementation, verification, research, and code quality. For external libraries, APIs and tools, research current version-appropriate documentation with available documentation tools. Report what was tested and its limits.

## Documentation research

Research IS required for explicit research requests, libraries, frameworks, SDKs, APIs, CLI tools, cloud services, model capabilities, version-dependent behavior, or dependency changes. Research is NOT required for isolated business-logic debugging, mechanical refactors, and questions fully answered by project code and tests.

Inspect manifests and installed versions. Use Context7, Mintlify Index, or official documentation where available. Identify sources to consult, scope, citations, and the dependency-impact conclusion. Record the evidence and keep research bounded. Delegate only when useful.

### codex-cli delegation guidance

- Sequential: Delegate only bounded, independent work; retain decisions and the final synthesis in the parent thread.
- Parallel: Delegate independent work in parallel when useful, then wait for every delegated result before continuing.
- Context Transfer: Give every delegated task a self-contained objective, scope, relevant context, restrictions, and output contract.
- Wait For Completion: Wait for the delegated result, then consolidate its findings in the parent thread.
- Inspect Progress: In the interactive CLI, use /agent to inspect delegated threads when needed.

<!-- ahk:generated e7b3026a918107816f18cac89d9749451faae7d57bd7638df6272de1e51d4c7a -->
