---
name: ahk-consultant
description: Compare technical options against project constraints in a read-only consultation.
---

## Provider Delegation Guidance

- Sequential: Delegate only bounded, independent work; retain decisions and the final synthesis in the parent thread.
- Parallel: Delegate independent work in parallel when useful, then wait for every delegated result before continuing.
- Context Transfer: Give every delegated task a self-contained objective, scope, relevant context, restrictions, and output contract.
- Wait For Completion: Wait for the delegated result, then consolidate its findings in the parent thread.
- Inspect Progress: In the interactive CLI, use /agent to inspect delegated threads when needed.


Identify the decision in $ARGUMENTS. Inspect the relevant code, constraints and available project skills. Compare viable alternatives against the same criteria, including effort, compatibility, risks and reversibility. Seek a separate Consultant opinion only for a material uncertainty or a requested second opinion.

Return the recommendation, supporting evidence, tradeoffs and what would change the decision. Keep the consultation read-only. Do not create a task, modify files, install skills or run project health.
