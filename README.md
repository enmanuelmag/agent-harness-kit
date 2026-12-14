# Agent Harness Kit 4

[![npm](https://img.shields.io/npm/v/@cardor/agent-harness-kit)](https://www.npmjs.com/package/@cardor/agent-harness-kit)
[![License](https://img.shields.io/npm/l/@cardor/agent-harness-kit)](LICENSE)

Agent Harness Kit (AHK) gives coding agents a project guide, reusable skills and a record of what they changed and tested. **Engineer** handles a task from investigation through implementation and verification. It can ask specialists for help without sending every change through a fixed sequence.

[Start a project](#start-a-project) · [Upgrade from v3](#upgrade-from-v3) · [Choose a skill](#choose-a-skill) · [Check a task](#check-a-task) · [Operate AHK](#operate-ahk) · [Develop locally](#develop-locally)

## Start a project

This branch targets **4.1.1**. Check the installed version before following this guide. Until the release is published, use the [local build](#develop-locally) to try the new commands. The npm badge shows the published version.

Use Node.js 22.14 or newer in the 22.x line, or 23.6 and later. SQLite uses a native module that may require a local build toolchain. After publication, install the CLI and run it from your project root.

```sh
npm install -g @cardor/agent-harness-kit@4.1.1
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

**The main session is Engineer.** Codex, Cursor and Grok Build read its instructions in `AGENTS.md`. AHK creates only Explorer, Consultant and Reviewer as separate agents for these hosts. Claude Code and both OpenCode variants use a native Engineer definition as the primary agent and respect an existing default selection.

For existing v4 projects, preview with `ahk upgrade --dry-run`, then run `ahk upgrade`. AHK backs up and retires matching generated copies of `.codex/agents/default.toml`, `.cursor/agents/engineer.md` and `.grok/agents/engineer.md` for configured providers. Review preserved files for instructions to move to `AGENTS.md`. Run `ahk check` and start a new session.

 OpenCode versions share paths and an executable, so read the [V2 migration notes](src/core/materializer/skills/ahk-docs/resources/opencode-v2.md) before switching. Provider permissions vary. Read-only instructions alone cannot prevent writes when the host grants write access.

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

## Inspect an existing project

These commands require AHK 4.1.0 or later. Run `ahk detect` first when you have not reviewed a project's configuration. It inventories local files without loading executable project settings. Check and migration previews load the project's AHK configuration, so use them only in trusted repositories.

```sh
ahk detect --json
ahk capabilities --provider codex-cli
ahk migrate provider --to cursor --dry-run --json
ahk check --json
```

The capability matrix describes AHK defaults. Verify actual permissions in your client. A migration preview lists target guides, roles, configuration locations and manual checks. It does not apply changes. Review existing files before running a real migration.

For CI, `ahk check` exits with **0** for a clean check or warnings only, **1** for inconsistencies and **2** for inspection errors. It checks guides, agents, packaged skills and the shape of the AHK MCP transport. It does not start servers. Detection recognizes TOML table headers. Review inline or dotted settings manually.

Init, build, sync and provider migration track verified agent and guide hashes in `.harness/generation-state.json`. A file matching a previous generation but differing from the new template is outdated. Local changes and older files without a known baseline produce warnings. Keep this local inventory when updating. It contains no recovery copy. Back up personal instructions separately.

### Adopt a project or add providers

For an existing repository without an AHK configuration, inspect the inventory and preview adoption. Use an explicit selection when OpenCode is ambiguous. Review the paths, provider permissions and MCP approvals before applying.

```sh
ahk detect
ahk init --adopt --dry-run
ahk init --adopt --provider codex-cli,claude-code --dry-run
ahk init --adopt --provider codex-cli,claude-code --yes
```

Adoption creates a JSON configuration, missing resources and the native starter health script. Replace the starter with your project checks. A second adoption leaves the configured project alone. If local storage survived a lost configuration, restore the original configuration and project ID before proceeding.

For a configured project, add `"providers": ["codex-cli", "claude-code"]` to the configuration. Keep `provider` equal to the first entry or omit it in JSON. Run `ahk sync` once. The primary provider owns shared `AGENTS.md`. Each client uses its own roles and skills with the same project ID, storage, task history and specifications. A second client must respect an existing claim. Reload clients after changes. Removing a provider from the list leaves its native files in place. OpenCode v1 and v2 cannot share a selection. V1 requires strict JSON in opencode.json.

### Preview, apply and recover

Update the installed CLI separately. Run these commands at the root of a trusted project.

```sh
ahk upgrade --dry-run --json
ahk upgrade --diff
ahk upgrade
ahk check --json
```

Both previews leave project files unchanged. The diff gives line ranges and hides the contents of private files. Interactive application asks for confirmation. In automation use `--yes` after inspection. Conflicts still block application. An old Lead or Builder requires a manual comparison with Engineer. Preserve its instructions outside the active roles and correct any native default-agent references before proceeding.

AHK stores original generated agents and guides by hash in `.harness/generation-bases/`. Skills use their existing inventory. Disjoint edits can merge with Git when a trusted baseline exists. Missing bases or overlapping edits require review. A customized MCP transport remains under your control. Keep backups, base files and local generation state private. They may contain sensitive project data.

```sh
ahk rollback --dry-run
ahk rollback --generation <backup-id> --yes
```

**MCP upgrades.** During authorized work in a trusted repository, Engineer can respond to an update notice by calling `ahk.upgrade` with no arguments. It installs a newer stable `@cardor/agent-harness-kit` release from npm using the active npm global installation or the project's package manager for a direct local dependency. The new CLI runs the project upgrade for all configured providers. Reconnect MCP when `restartRequired` is true. Other projects sharing the installation still need their own resource refresh.

If npm is unreachable, the tool uses installed templates and reports the skipped registry check. For a project-only preview and apply, use `ahk.upgrade.plan` and `ahk.upgrade.apply`. If the package installs but project files conflict, resolve them before retrying. **Rollback is manual.** Run `ahk rollback --dry-run` then `ahk rollback` yourself. Recovery covers generated files only. Package versions, dependency manifests and lockfiles require separate recovery.

Recovery defaults to the latest completed transaction under `.harness/backups/`. It restores tracked project files, including local generation records, and refuses to overwrite subsequent edits. A rollback creates a new recovery point. The CLI package, task databases and external services remain unchanged. Keep a separate database backup. When restoring a pre-adoption state, retain your project configuration separately if you have since created tasks. No automatic backup pruning is performed.

For CI, run `ahk check --json` after installing the pinned CLI and restoring the generated resources. A missing file fails the job. Inspect warnings before regeneration and avoid automatically forcing replacement.

### Dashboard Environment

Open `ahk dashboard` and select **Environment**. Compare configured and detected providers, inspect agents, skills and MCP names, review capability limitations and locate backups. Select a task to follow rule evidence. Refresh rereads local resources. Restart the dashboard after editing project configuration. The page is read-only. Preview or apply changes with the CLI.

### Optional architecture rules

Add a section like this to your project configuration to include guidance in generated project instructions.

```json
{
  "architecture": {
    "rules": [
      {
        "id": "domain-isolation",
        "description": "Keep database imports out of domain modules.",
        "verification": "pnpm test:architecture",
        "severity": "warning",
        "requiresReview": true
      }
    ]
  }
}
```

Omit `architecture` or use an empty rules list for the original behavior. IDs must be unique. Verification text documents a suggestion and is never executed by AHK. Warnings are advisory. A rule with `requiresReview: true` requires an independent verdict regardless of severity. Changing the implementation or review policy invalidates the approval.

For `severity: "error"`, implement the check in the trusted native health script. During task-bound health runs AHK sets `AHK_RULE_RESULTS`. Write one result per ID after running its check. For example, a Unix project that defines a test:architecture script can use the following.

```sh
if pnpm test:architecture; then
  result=passed
else
  result=failed
fi
if [ -n "${AHK_RULE_RESULTS:-}" ]; then
  printf 'domain-isolation=%s\n' "$result" >> "$AHK_RULE_RESULTS"
fi
[ "$result" = passed ] || exit 1
```

A Windows batch script can append `echo domain-isolation=passed>>"%AHK_RULE_RESULTS%"` after checking the test exit status and confirming that the variable exists. Record a failure when the test fails. Missing, malformed, duplicate or failed mandatory proof prevents closure. The result file is limited to 64 KiB. Manual checks cannot replace the final task run.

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

Use the local build for features that have not yet been released on npm. Keep `release/v3` for v3 maintenance. A local build or tarball does not publish a release.

[Changelog](CHANGELOG.md) · [Report a security issue](SECURITY.md) · [Apache 2.0 license](LICENSE)
