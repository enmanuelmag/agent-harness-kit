# MCP and tracked lifecycle

MCP is the source of truth for tracked tasks, actions, handoffs, health records, and acceptance evidence. Markdown specifications are filesystem artifacts; they are related to task work but are not rows in the task database.

Engineer claims or resumes the task, implements it and records actual work. Use handoffs only to transfer work. Explorer investigates, Consultant advises and Reviewer assesses the result independently.

For authentication, permissions, destructive migrations, incompatible public contracts or explicit requests, Engineer calls `tasks.review.require` with a reason. Complete implementation before requesting a Reviewer decision. Reviewer records `actions.review.verdict` with evidence and completes the review. Further implementation requires another review. If independent review is unavailable, keep the requirement open.

`tasks.claim` runs server-owned native health before normal implementation. A passing result enters normal mode. A failed result enters blocked mode: diagnosis remains available, but implementation is denied until `tasks.repair.begin(taskId, actor, reason, scope)` records a bounded repair authorization. `tasks.update(taskId, 'done')` runs fresh final health and closes only when it passes.

Health proof must come from a real project command. A placeholder or dummy success cannot establish completion.

Useful MCP families include:

- `tasks.*` for creation, claim, status, acceptance, and closure;
- `actions.*` for started work, recorded results, compact reads, and recipient-directed handoffs;
- `docs.*` and `specs.*` for document search and specification lifecycle;
- `health.run` for a diagnostic rerun.

Exact tool availability can vary by package version and provider configuration. Inspect the installed tool list when an exact name matters.
