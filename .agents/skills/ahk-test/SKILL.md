---
name: ahk-test
description: Design, write, and run behavior-focused tests for an objective or existing code. Writes test files only and reports evidence. No tasks created, no harness tracking.
---

## Provider Delegation Guidance

- Sequential: Delegate only bounded, independent work; retain decisions and the final synthesis in the parent thread.
- Parallel: Delegate independent work in parallel when useful, then wait for every delegated result before continuing.
- Context Transfer: Give every delegated task a self-contained objective, scope, relevant context, restrictions, and output contract.
- Wait For Completion: Wait for the delegated result, then consolidate its findings in the parent thread.
- Inspect Progress: In the interactive CLI, use /agent to inspect delegated threads when needed.


You are in **lightweight test mode**. The testing objective: $ARGUMENTS

> If `$ARGUMENTS` is empty, ask the user what behavior they want tested before doing anything else.

## Rules
- NO MCP calls — no tasks.*, no actions.*, no tasks.acceptance.update
- NO harness task creation or state changes
- Production files are READ-ONLY unless the user explicitly authorizes production changes
- Do not install dependencies or change test configuration without explicit authorization
- Run health.sh only when the user requests full harness verification or it is the repository's relevant test entrypoint; never use it instead of the focused test
- Do not delete, weaken, skip, or rewrite existing expectations to make the suite pass
- Do not add `.only`, `.skip`, `.todo`, or snapshots by default
- A test file is not evidence until its command has run

## Process

Read the unit under test, its callers, the project test scripts and adjacent tests. Build a matrix with Behavior, Input or action, Expected observable result, Test level and Source of expectation. Stop and ask the user before any write if the expected behavior is missing or contradictory. Keep new test-only files under the area's `__tests__/` directory when that matches the project's test discovery conventions. Implement only the authorized tests and fixtures, following project conventions. Use Explorer only for independent research. Run focused tests and proportional regression checks, then report failures and limitations. Request a separate Reviewer when required. Request no file edits from the reviewer.

## Required output format

---

**Test matrix**
Behavior, input/action, expected result, level, and source.

**Files changed**
Test files created or modified. State explicitly when no files were written.

**Verification**
Commands run, exit status, and relevant result.

**Evidence boundary**
What these tests prove and what still requires typecheck, build, browser, network, deployment, or manual verification.

**Blocked or next step**
Omit when nothing remains. If production appears wrong, describe the separate change needed without making it.

---
