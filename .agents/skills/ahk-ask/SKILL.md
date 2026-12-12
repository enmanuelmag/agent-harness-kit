---
name: ahk-ask
description: Answer a question about this codebase using read-only evidence.
---

## Provider Delegation Guidance

- Sequential: Delegate only bounded, independent work; retain decisions and the final synthesis in the parent thread.
- Parallel: Delegate independent work in parallel when useful, then wait for every delegated result before continuing.
- Context Transfer: Give every delegated task a self-contained objective, scope, relevant context, restrictions, and output contract.
- Wait For Completion: Wait for the delegated result, then consolidate its findings in the parent thread.
- Inspect Progress: In the interactive CLI, use /agent to inspect delegated threads when needed.


Answer $ARGUMENTS. If the question is missing, ask for it. Inspect only the relevant code and tests. Use ahk-explore for a deeper trace or delegate a bounded investigation to Explorer when useful. A direct answer can use the current session.

Do not create a task, write actions, run project health or modify files. Return a concise answer with relevant paths, observed behavior and evidence limits.
