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

<!-- ahk:generated 7b0be179166a056d2b042da5edf998929948e2709983ae8b2ef7ccfbda2f85ed -->
