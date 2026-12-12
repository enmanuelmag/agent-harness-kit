# Agent Harness Kit 4

[![npm](https://img.shields.io/npm/v/@cardor/agent-harness-kit)](https://www.npmjs.com/package/@cardor/agent-harness-kit)
[![License](https://img.shields.io/npm/l/@cardor/agent-harness-kit)](LICENSE)

Agent Harness Kit (AHK) gives coding agents a project guide, reusable skills and a record of what they changed and tested. **Engineer** handles a task from investigation through implementation and verification. It can ask specialists for help without sending every change through a fixed sequence.

[Start a project](#start-a-project) · [Upgrade from v3](#upgrade-from-v3) · [Choose a skill](#choose-a-skill) · [Check a task](#check-a-task) · [Operate AHK](#operate-ahk) · [Develop locally](#develop-locally)

## Start a project

This branch targets **4.0.0**. Check the installed version before following this guide. Until the release is published, use the [local build](#develop-locally) to try v4. The npm badge shows the published version.

Use Node.js 22.14 or newer in the 22.x line, or 23.6 and later. SQLite uses a native module that may require a local build toolchain. After publication, install the CLI and run it from your project root.

```sh
npm install -g @cardor/agent-harness-kit@4.0.0
ahk --version
ahk init
```

1. Choose your provider, documentation directory and storage scope. Optional local sounds and provider hooks are separate choices.
2. Inspect the project guide, new provider files and the health script. Replace starter checks with commands that prove the project builds and works. AHK preserves an existing native health script.
3. Run `ahk doctor` to check generated files and `ahk health` to exercise the script. Open or restart the provider in this directory so it loads the project guide and MCP server.

Try a read-only question first.

> Use ahk-explore to trace where an invalid request is rejected. Show me the entry point, the error response and the relevant tests.

Then give Engineer an explicit change with a result you can verify.

> Use ahk-implement to reject a blank project name. Keep valid names working, add a regression test and show the test result before closing the task.

For a focused change, Engineer can do all of this in one session. `ahk status` shows the work recorded through MCP.

### Provider setup

| Provider | Value for `--provider` | Agent files | MCP configuration |
| --- | --- | --- | --- |
| Claude Code | `claude-code` | `.claude/agents/` | `.mcp.json` |
| Codex CLI | `codex-cli` | `.codex/agents/` | `.codex/config.toml` |
| Cursor | `cursor` | `.cursor/agents/` | `.cursor/mcp.json` |
| Grok Build | `grok-cli` | `.grok/agents/` | `.grok/config.toml` |
| OpenCode | `opencode` | `.opencode/agents/` | `opencode.json` |
| OpenCode V2 | `opencode-v2` | `.opencode/agents/` | `opencode.json` or `opencode.jsonc` |

Select models and reasoning effort in your provider. AHK generates role definitions without pinning either setting. Engineer can choose a delegate model only when the host permits it and your instructions allow it. Otherwise the host resolves the defaults. A subagent may inherit the full cost of the session.

Codex reads project instructions from `AGENTS.md`. Its `default.toml` defines the fallback subagent. OpenCode versions share paths and an executable, so read the [V2 migration notes](src/core/materializer/skills/ahk-docs/resources/opencode-v2.md) before switching. Provider permissions vary. Read-only instructions alone cannot prevent writes when the host grants write access.

## Upgrade from v3

**Inspect your files before forcing regeneration.** Existing role files can contain custom instructions. Keep the project configuration, project ID, task storage and native health script.

1. Record `ahk status` and save a recovery copy of your project guide, native provider configuration, role files, skills and `.harness/skills-state.json`. Keep your normal database backup. Stop active edits during the upgrade.
2. Update the CLI used by this project. Confirm `ahk --version`, reconnect MCP and run `ahk doctor`. Inspect the reported legacy paths. For a preview through MCP, request `ahk.sync.plan` with `force: true` and review the paths before applying anything.
3. Compare your v3 Lead and Builder instructions with the responsibilities of Engineer. Check native default-agent references, custom permissions and any project model settings. Existing native settings can still affect sessions. If Claude’s `agent` or OpenCode’s `default_agent` names a retired role, change it to `engineer` or select your preferred active agent before regeneration.
4. Once ready to replace the generated roles, run `ahk build --force`. Save the backup paths it reports. This step replaces existing agent definitions and retires legacy role files. Reapply relevant personal instructions to Engineer. Keep provider-specific choices in the provider.
5. Reload the provider. Check `ahk doctor`, `ahk health` and `ahk status`. Verify four active roles, then resume any open task. Earlier actions retain their original authors. An ordinary `ahk build` preserves existing agent files.

Remove v3 model-management steps from scripts. The former `ahk models` command, its MCP equivalents, and sync flags for saving or capturing model choices have been retired. No catalog login is needed to generate agents.

**Recovery.** Stop the provider, set aside changes made since the upgrade, and restore the affected files from the reported backups and your pre-upgrade copy. Remove only newly generated files you have identified. Restore the matching skill state before returning to the previous CLI version. Older generators refuse to overwrite newer skills. Keep the task database intact. A reset clears work and is unnecessary for an upgrade.

## When specialists help

| Role | Example | Expected result |
| --- | --- | --- |
| Engineer | Fix a failing validation rule | A scoped change, tests, evidence and task closure |
| Explorer | Trace independent callers across services | Paths, observed behavior and gaps |
| Consultant | Compare two migration strategies | Tradeoffs, risks and a recommendation |
| Reviewer | Check a change to sign-in permissions | Findings and an independent verdict |

Engineer can consult a specialist directly. For example, two Explorers can inspect independent consumers of a public interface while Engineer checks the producer. Each gets a bounded question. Engineer waits for the results needed to make a decision and records a handoff only when transferring work.

**Independent review is required** for authentication, permissions, destructive migrations, incompatible public contracts and explicit user requests. Engineer records the requirement via `tasks.review.require`. A separate Reviewer compares the request and criteria with the diff and verification evidence, records `actions.review.verdict` and completes the review action. Corrections require fresh review. If an independent reviewer is unavailable, the task stays open.

Risk classification depends on the user or Engineer declaring the requirement. The server checks recorded evidence. Record subsequent edits as a new implementation action so an old verdict cannot be reused. A role name by itself cannot authenticate the person or process behind it.

## Choose a skill

Ask for a skill by name when you want a particular procedure. The same session can use several skills.

| Goal | Skill | Output |
| --- | --- | --- |
| Understand AHK | `ahk-docs` | Offline product guide |
| Ask a focused code question | `ahk-ask` | Read-only answer |
| Trace a dependency or request | `ahk-explore` | Source and test map |
| Diagnose a defect | `ahk-triage` | Evidence and possible causes |
| Compare options | `ahk-consultant` | Technical advice |
| Clarify an actor and goal | `ahk-use-case` | Use case draft |
| Define behavior and acceptance | `ahk-spec` | Functional specification |
| Specify a feature or defect | `ahk-feature`, `ahk-fix` | Focused functional draft |
| Design from approved scope | `ahk-spec-tech` | Linked technical draft |
| Make an authorized change | `ahk-implement` | Tracked implementation |
| Add tests only | `ahk-test` | Tests and execution results |
| Preview a review | `ahk-review` | Findings without tracked approval |
| Check acceptance | `ahk-verify` | Evidence and outstanding checks |

A clear request can go directly to implementation when authorized. For design work, start with the smallest useful document. Use cases live in `docs/use-cases/` and specifications in `docs/specs/` by default. MCP assigns dated filenames and returns the actual path. Relationships use stable logical slugs. Drafts require explicit approval. Authorize implementation separately.

## Check a task

| Stage | What to verify |
| --- | --- |
| Claim | `tasks.claim` runs the native project health script. Inspect execution mode before editing. |
| Repair | If blocked, diagnose first. Use `tasks.repair.begin` only for a bounded repair of the failing check, with actor, reason and scope. |
| Work | Record actual actions, changed files, tests and blockers. Use `actions.list` and targeted section reads to resume. |
| Review | Record the independent verdict when required. A self-review cannot satisfy this requirement. |
| Close | Mark demonstrated criteria met. `tasks.update` with `done` runs fresh health before completion. |

A manual `ahk health` or diagnostic `health.run` helps reproduce failures. Neither replaces the final check. On Windows, use the project's native batch script. On Unix-like systems, use the shell script. A passing setup check says nothing about application behavior.

## Operate AHK

| Command | Purpose |
| --- | --- |
| `ahk status --json` | Inspect current work from a script |
| `ahk dashboard` | Browse tasks, actions and evidence locally |
| `ahk doctor --db` | Inspect setup and optional cached storage diagnostics |
| `ahk build`, `ahk sync` | Refresh generated content while preserving existing agent definitions |
| `ahk export --json` | Export task data for inspection |
| `ahk migrate storage --dry-run` | Preview a storage move with the intended destination options |
| `ahk notifications status` | Inspect optional local sounds and hook configuration |

CLI installation and database location are independent. Local SQLite normally uses `.harness/harness.db`. Global SQLite uses `~/.harness/dbs/<projectId>/harness.db`. Agent files stay in the project. Keep the project ID stable when moving a checkout. Close other database writers before maintenance.

See the offline guides for [CLI options](src/core/materializer/skills/ahk-docs/resources/cli-and-configuration.md), [MCP operations](src/core/materializer/skills/ahk-docs/resources/mcp-tools.md), [backup and recovery](src/core/materializer/skills/ahk-docs/resources/maintenance.md) and [notifications](src/core/materializer/skills/ahk-docs/resources/notifications.md).

## Develop locally

Use the package manager version pinned in `package.json` and a supported Node.js runtime.

```sh
pnpm install --frozen-lockfile
pnpm run lint:check
pnpm run build
pnpm test
node bin/ahk.js --version
pnpm pack --dry-run
```

To try the local CLI in a disposable project, run `node /absolute/path/to/agent-harness-kit/bin/ahk.js init` from that directory. Verify which executable your provider launches before testing MCP. The packaged guide and role templates live in [the materializer](src/core/materializer/).

Development for 4.0.0 happens on `release/v4`. After review and release approval, integrate the validated revision into `main`. Keep `release/v3` for v3 maintenance. A local build or tarball does not publish a release.

[Changelog](CHANGELOG.md) · [Report a security issue](SECURITY.md) · [Apache 2.0 license](LICENSE)
