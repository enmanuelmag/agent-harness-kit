---
name: ahk-implement
description: Implement an authorized change within a tracked AHK task, from claim through verification.
---

Confirm the requested change and observable acceptance criteria. A question or an approved document alone does not authorize editing. Resume the relevant task or claim it through MCP. Inspect execution mode and initial health before writing. While blocked, limit work to diagnosis unless an audited repair explicitly covers the failure.

1. Trace the affected behavior and tests. Plan only the steps needed for this scope. Classify risk, including authentication, permissions, destructive migrations and incompatible public contracts. Call `tasks.review.require(taskId, reason)` for high risk or a user request.
2. Start an Engineer action. Preserve unrelated work. Make focused changes and add regression coverage. Apply engineering-code-review when available. Avoid unrelated refactors.
3. Use the current session by default. Delegate only bounded work with useful independent context. Record handoffs for actual transfers. Resolve dependencies before relying on a specialist result.
4. Record changes, evidence and outstanding risks. Complete the implementation action, then use ahk-verify. After any corrections, repeat affected checks and obtain a fresh required independent review.
5. Close through tasks.update only after acceptance and required review. Report final health, limits and pending actions truthfully. Never infer authorization to publish or push.
