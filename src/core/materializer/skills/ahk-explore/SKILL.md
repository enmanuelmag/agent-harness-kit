---
name: ahk-explore
description: Trace code paths, dependencies and tests for a bounded question without changing the project.
---

Start with the question in $ARGUMENTS and identify the smallest useful entry point. Read the project instructions and current checkout. Treat generated maps and earlier findings as navigation aids.

1. Trace the caller, implementation, observable result and relevant failure paths. Inspect nearby tests for the expected behavior.
2. If the question depends on a library contract, check the installed version and its primary documentation. Separate that contract from observed project behavior.
3. Work directly for a focused search. Delegate independent areas to Explorer only when separate contexts help. Give each investigation a concrete question and evidence boundary.
4. Return file and line references, what the code establishes, what remains uncertain and the smallest useful verification. Distinguish static inspection from observed execution.

Keep this investigation read-only. Do not start a task for a question, change files or run commands that mutate project state.
