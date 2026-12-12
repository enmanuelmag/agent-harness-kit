# CLI and configuration

Run commands from the project that contains `agent-harness-kit.config.*`.

| Command | Use |
| --- | --- |
| `ahk init` | Interactively scaffold the current directory. Flags include `--name`, `--provider`, `--docs`, and `--storage-scope local|global`. |
| `ahk build` | Reconcile generated files from configuration. `--force` overwrites existing agent files only after a backup. `--watch` rebuilds on config changes. |
| `ahk sync` | Synchronize generated files. Inspect customizations before choosing `--force`, which backs up and replaces agent definitions. |
| `ahk health` | Run the configured native health script manually and statelessly. |
| `ahk status` | Show tasks and active actions; `--json` is available. |
| `ahk dashboard` | Serve the local dashboard; `--port` accepts 1–65535 and `--no-open` avoids opening a browser. |
| `ahk serve` | Start the stdio MCP server; `--port` stores an optional port hint. |
| `ahk notifications status/install/uninstall` | Inspect optional sound settings or explicitly manage owned provider hooks; `--provider` selects the host. |
| `ahk notifications enable/disable/configure` | Persist explicitly scoped project/global settings; configure accepts JSON `--patch` and comma-separated `--unset`. |
| `ahk notify attention --request-id <id>` | Emit an explicit attention request when sounds are enabled. |
| `ahk doctor` | Read-only check of package version, agent-file presence, and generated skill state. Optional `--db` reports cached history/storage diagnostics on stderr. Agent files are existence-only checks; canonical skill manifests/resources are byte-checked for missing or outdated bytes. |
| `ahk export` | Export database content. Use `--sql` or `--json`, with `--output` for a file. Overwriting an existing output requires `--force` and creates a backup. |
| `ahk reset` | Clear harness data or provider agent files. `--force` skips confirmation. |
| `ahk migrate provider` | Migrate provider-specific material; the legacy `ahk migrate` form remains an alias. |
| `ahk migrate storage` | Preview or migrate local/global and database storage. `--dry-run` previews; `--force` is required for a non-empty destination and writes a backup first. |
| `ahk migrate specs` | Preview legacy specification-kind migration. Use `--apply` only after reviewing the preview. |

`task add`, `task list`, `task edit`, and `task done <id|slug>` are interactive or direct CLI helpers. `ahk export --json` writes JSON to stdout unless `--output` is provided. SQL export currently reports the direct-SQLite alternative instead of generating a dump. `ahk reset` clears SQLite workflow data transactionally after confirmation or with `--force`, preserves the DB file/inode/schema and writes a consistent JSON backup; `--provider <provider>` additionally offers removal of that provider's four role files. It does not reset remote databases. Storage maintenance refuses other live AHK owners, fences stale configurations/handles, and retains the original SQLite source after migration. Stop unmanaged native writers first; this is a snapshot migration, not ongoing replication.

## Configuration and generated files

Managed operational updates and sound overrides are stored atomically in `agent-harness-kit.config.local.json`. They merge over the base configuration without rewriting TS/MJS/CJS source or unrelated keys. Notification precedence is defaults, global JSON, base project, then managed project; explicit unsetting restores inheritance. Global ledger caps cannot be overridden per project. Init asks independent default-off sound activation and hook-installation questions; explicit `--[no-]notifications` and `--[no-]notification-hooks` skip them.

Public maintenance operations also have structured MCP equivalents. See [the operation matrix and agent maintenance capabilities](mcp-tools.md). Missing project configuration allows `ahk serve` setup mode; invalid existing configuration remains an error. MCP never prompts, nests another CLI/server or promises unsupported migrations.

The configuration records project metadata, provider, docs location, database and storage options, health-script path, and MCP settings. `init` selects a suitable supported config format for the project; do not rely on a particular extension without inspecting what it generated.

For a typed project configuration, the important shape is:

```ts
import type { HarnessConfig } from '@cardor/agent-harness-kit'

const config: HarnessConfig = {
  project: { name: 'my-project', description: '...', docsPath: './docs' },
  provider: 'codex-cli',
  database: { type: 'sqlite' },
  storage: {
    dir: '.harness',
    tasks: { adapter: 'mcp' },
    sections: { toolsUsed: true, filesModified: true, result: true, blockers: true, nextSteps: false },
    scope: 'local',
    projectId: 'stable-project-id',
  },
  health: { scriptPath: './health.sh', required: true },
  tools: { mcp: { enabled: true, port: 3742 }, scripts: { enabled: true, outputDir: './.harness/scripts' } },
}

export default config
```

With local SQLite storage, the default path is `.harness/harness.db`. With global SQLite storage, the file is exactly `~/.harness/dbs/<projectId>/harness.db` (resolved from the platform home directory, not an environment-variable assumption). A global scope ignores a local SQLite path override.

The provider materializer creates `AGENTS.md`, native provider agent files, MCP configuration, and skills. Existing agent files are user-owned: normal build creates missing files and preserves existing files. Skills are generated inventory: doctor can report missing or outdated canonical resources.

Claude configuration reads project-root `.mcp.json`. Codex, Cursor, Grok Build, and OpenCode receive their native project files. Restart or reopen the provider after changes that require it to reload MCP configuration.

## Environment diagnostics

- `ahk detect --json` inventories project artifacts, including MCP names. TOML detection reads table headers only. Check ambiguous OpenCode variants manually.
- `ahk capabilities [--provider <provider>] [--json]` describes generated defaults and manual checks. Confirm permissions in the active client.
- `ahk migrate provider --to <provider> --dry-run [--json]` lists target paths, differences and known blockers. Save personal edits before applying a real migration.
- `ahk check [--json]` compares agents, guides and packaged skills, then looks for the AHK MCP entry when enabled. Exit codes are 0 for success with optional warnings, 1 for inconsistencies and 2 for inspection errors. Check and migration previews load project configuration. Use only in trusted projects.

Keep `.harness/generation-state.json` locally. AHK records verified agent and guide hashes per provider when generating files. Unverified or customized files require manual review. The inventory cannot restore content.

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

Recovery defaults to the latest completed transaction under `.harness/backups/`. It restores tracked project files, including local generation records, and refuses to overwrite subsequent edits. A rollback creates a new recovery point. The CLI package, task databases and external services remain unchanged. Keep a separate database backup. When restoring a pre-adoption state, retain your project configuration separately if you have since created tasks. No automatic backup pruning is performed.

For CI, run `ahk check --json` after installing the pinned CLI and restoring the generated resources. A missing file fails the job. Inspect warnings before regeneration and avoid automatically forcing replacement.

### Dashboard Environment

Open `ahk dashboard` and select **Environment**. Compare configured and detected providers, inspect agents, skills and MCP names, review capability limitations and locate backups. Select a task to follow rule evidence. Refresh rereads local resources. Restart the dashboard after editing project configuration. The page is read-only. Preview or apply changes with the CLI.

### Architecture rules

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
