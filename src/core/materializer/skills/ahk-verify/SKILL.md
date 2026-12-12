---
name: ahk-verify
description: Check acceptance criteria against observed results and distinguish self-checks from independent review.
---

For each acceptance criterion, name the observable result and the evidence needed. Inspect the actual diff and scope. Run focused tests first, then relevant integration checks and a build or smoke check when applicable. Record the environment, command, result and any untested boundaries. Do not claim remote or production success from local checks.

Self-review is appropriate for ordinary work. For authentication, permissions, destructive migrations, incompatible public contracts or user-requested independent review, obtain a separate Reviewer verdict against the final implementation. Reviewer records the decision with `actions.review.verdict(actionId, verdict, evidence)`. Supply the request, criteria, diff and evidence. A self-check or a completed review without approval cannot substitute. If the reviewer is unavailable or reports blockers, leave the requirement open. Correct defects through Engineer and repeat affected verification and review.

For a tracked task, mark only demonstrated criteria met and report missing evidence. A diagnostic health run cannot replace the server's fresh final check. A standalone verification request does not authorize edits or task closure.
