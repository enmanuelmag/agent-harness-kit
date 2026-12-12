# OpenCode V2

## Select and configure

Select `OpenCode V2` in `ahk init` or migrate an existing project with `ahk migrate --to opencode-v2`. The original `opencode` provider continues generating v1 configuration. AHK does not install either runtime, change your PATH or edit global OpenCode configuration. Both versions use the same executable and `.opencode` directories; this is a format selection, not side-by-side isolation.

Project configuration is inspected at `opencode.json`, `opencode.jsonc`, `.opencode/opencode.json` and `.opencode/opencode.jsonc`. A new project uses root `opencode.json`. An existing unambiguous AHK entry determines the editing target; multiple AHK entries or multiple unrelated candidate files without a clear target require consolidation. Invalid JSONC, duplicate keys, invalid MCP shape and symlinked paths fail without replacing source bytes. Localized JSONC edits preserve comments, other servers and settings. Existing explicit native server settings are preserved; edit your command intentionally if changing an existing custom MCP invocation.

The AHK server remains local stdio with the detected package manager's command. Native configuration lives under `mcp.servers.agent-harness-kit`, using `disabled` and `codemode: false` for new entries. The default legacy MCP protocol is retained. Other servers, OAuth settings and global policies are not converted. AHK's v2 compaction defaults use `auto` and `buffer`; it does not generate ignored `prune`/`reserved` fields.

## Agents and skills

The four role files live under `.opencode/agents/`. Engineer is primary and can delegate bounded work to Explorer, Consultant and Reviewer. Skills live under `.opencode/skills/` and the project guide is `AGENTS.md`.

Choose model and reasoning settings in the provider. AHK generates role instructions and permissions without pinning model metadata.

Nonimplementers deny edit and shell by default; exact inspection commands are allowed. Reviewer also receives explicit standard health/test/build commands, which may produce local artifacts. Engineer may edit and asks for shell approval. OpenCode rules use last match precedence, and administrator policies can still restrict them. Permissions are tool controls, not an OS sandbox. The v2 defaults retain asking before external-directory access rather than silently inheriting v2's broader default.

## Migration and recovery

A provider migration inspects the shared configuration, generated destination types and role files before generating anything. Both the source and destination plugin files and ownership manifests are checked before uninstalling or converting any content, including incompatible manifests whose target file is missing. Recognized unmodified canonical v1 role files and the generated v1 MCP entry can be converted; a customized v1 role, transport or plugin produces a conflict even if force was requested. Resolve custom content explicitly before repeating the migration. Native v2 customized role files remain preserved. Unrelated plugins, commands, credentials and provider definitions are not converted.

The maintenance result reports a backup directory under `.harness/backups/maintenance-<id>`. It contains the previous files before conversion, including the managed provider overlay, skills state and owned notification manifests when present. Review the result and keep the directory until validation is complete. Generation finishes before the provider overlay is changed. Multi-file filesystem operations are not a global atomic transaction; a later write failure requires recovery from the verified backup. Every failed apply after backup reports `data.backupDir` and `data.recovery`, including a final provider-overlay save failure. This metadata is a recovery path, not a claim that earlier file changes were rolled back.

Returning directly with `ahk migrate --to opencode` is refused while the current provider is v2. Recover the pre-v2 setup first:

1. Stop the project's OpenCode service and AHK watcher. Preserve any files you edited after migration separately.
2. Review the reported backup against the current AHK role/config/plugin files. Restore only the files actually transformed by AHK, not entire shared directories or unrelated user files.
3. Restore the prior managed provider overlay if it existed; if migration created it, remove only the new provider/preference changes after reviewing any later edits. The base executable configuration is not rewritten by provider migration.
4. Restore the matching skills state and owned notification manifest with their original files. Remove the newly generated owned v2 plugin only when unmodified; restore the owned v1 plugin from its backup if one existed.
5. Verify the provider reports `opencode`, the AHK MCP entry/agents use v1, and the intended v1 binary is selected before restarting it. Re-run doctor and project checks. Do not feed native v2-only shapes to v1 or auto-convert unrelated v2 settings.

For a failure before a successful migration, use the same reported backup/review process. Never restore over later personal edits without preserving them. Reset refuses customized shared v2 role files rather than deleting them merely because their filenames are canonical. An opposite `--provider opencode`/`--provider opencode-v2` flag cannot bypass the actual workspace provider or delete native v2 files under a v1 identity.

## Notifications and diagnostics

Install explicitly using `ahk notifications install --provider opencode-v2`; uninstall removes only hash-verified owned content. The local plugin uses the OpenCode v2 host-provided plugin API. AHK does not install dependencies into your project to resolve that API. Owned v1 plugins are retired during migration to avoid duplicate discovery; customized plugins are preserved as conflicts.

The v2 adapter uses durable execution IDs, verifies parent/location, binds successful structured AHK MCP output, and emits completion only on successful main-session execution. Idle, failure, interruption and child sessions do not produce success. Queues and processes are bounded; cleanup cancels subscriptions and active children. Delivery remains best-effort and disabled by default unless project/global notification settings enable it. It never changes task/health results or implies audible playback.

`ahk doctor` and MCP `ahk.doctor` include additive `opencodeV2` diagnostics for effective config path, legacy/native conflicts, agent modes/permissions, incompatible v1 plugin and the binary version found on PATH. Doctor does not run a model session: `runtimeVerified` is always false. Missing or v1 binaries are reported without installation. Existing doctor lib/agent/skill output remains unchanged for other providers.

## Verification boundary

Historical integration evidence for OpenCode 2.1.4 predates the AHK 4 role changes. Verify provider loading, role permissions, skill discovery, MCP and notification behavior in the installed host before claiming live compatibility.

Automated tests separately verify JSONC preservation and errors, idempotence, conflicts, shared-path migration/backups, permissions, event normalization and owned plugin installation. The existing notification ledger/player tests remain applicable to normalized v2 HookActions. Record full health and review results separately; a valid generated JSON file alone is not proof of runtime integration.

Official references: [migration](https://opencode.ai/v2/docs/migrate-v1/), [MCP](https://opencode.ai/v2/docs/mcp-servers/), [agents](https://opencode.ai/v2/docs/agents/), [permissions](https://opencode.ai/v2/docs/permissions/), [plugins](https://opencode.ai/v2/docs/build/plugins/migrate-v1/).
