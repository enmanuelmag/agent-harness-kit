# Changelog

## 4.1.1

### Added

- Engineer can call `ahk.upgrade` to install a newer stable npm release and refresh project files in one call. The two-step project preview and apply remain available. Rollback is now manual through the CLI only.

### Fixed

- Keep Engineer in the main conversation. Codex, Cursor and Grok Build generate three specialist files. Claude Code and OpenCode keep their native primary agent, and OpenCode v1 now makes each role's mode explicit.
- Run `ahk upgrade` to retire matching generated duplicate Engineer files with preview, backup and rollback. Customized copies are preserved for manual review.

## 4.1.0

### Added

- Inspect local tools with `ahk detect`, compare provider capabilities and preview migrations. Use `ahk init --adopt` to add AHK to an existing project.
- Configure multiple providers and run `ahk sync` once. All selected clients share task history and project storage.
- Preview and merge generated updates with `ahk upgrade`, inspect consistency with `ahk check` and recover a previous generation with `ahk rollback`.
- Define optional architecture rules requiring native health evidence or an independent review before closing tasks.
- Inspect providers, agents, skills, MCP servers, rule evidence and backups in the dashboard's Environment view.

### Upgrade notes

- Existing single-provider configurations remain supported. Run `ahk upgrade --dry-run` before applying changes. Keep local backups and generation records private.
- See the [environment guide](README.md#inspect-an-existing-project) for adoption, recovery and CI examples.

## 4.0.0

- Engineer owns implementation and delegates investigations, design questions and independent reviews when needed. High-risk changes require independent review.
- Use the provider's native model and reasoning settings. AHK no longer prompts for them, manages catalogs or offers model configuration commands and MCP tools.
- Review existing agent customizations before upgrading. See the [v3 migration guide](README.md#upgrade-from-v3) for backups and recovery.
- New exploration, implementation and verification skills support direct execution. Existing task history retains its original role names.

## [3.7.0] — prepared, unpublished

### Changed

- Lead, builder and reviewer now proactively use the optional `engineering-code-review` skill for implementation work. If it is missing, they recommend its source without blocking; builder readability changes preserve behavior and reviewer findings follow project requirements and evidence.

## [3.2.0]

### Fixed

- Windows native health execution now shares one command construction path for manual `ahk health`, MCP maintenance health, and task health gates. The batch pathname is passed through a child-only environment variable with verbatim arguments to `cmd.exe`, avoiding incompatible automatic argument escaping and a second `CALL` expansion. Paths with spaces, shell punctuation, and literal percent expressions are covered by focused native execution tests.

### Upgrade

- After publication, update the global or project AHK installation to 3.2.0 and restart the provider or reconnect its MCP server before rerunning health. Existing health scripts and configuration need no migration, regeneration, or Claude repair prompt. Updates remain advisory and are not automatically installed.

### Verification

- Added a focused Windows workflow on Node 22.14.0 and 24.x for both native health runners, successful and failed exits, retained output, and unchanged project files. Local Bash execution does not establish Windows execution; check the Windows workflow result for the commit being released.

## [3.0.0]

### Changed

- Tuned the existing local notification sounds: `provider.completed` is 20% louder and `attention.requested` is 25% louder. `health.blocked` now uses a composed double-pulse version of the approved High Minimal notification sound; its first pulse is shortened, its second keeps the full fade-out, and the asset plays once per event.

## [3.0.0-rc.4]

### Added

- Structured MCP equivalents of public CLI maintenance and setup: configless initialization, bounded sync/migration/reset plans, explicit model preservation, exports, status and stateless health, plus managed dashboard/watch lifecycles. Valid configurations with a busy or retired database can start in maintenance-only mode: maintenance tools remain available while business operations are fenced. Agents can detect supported drift, apply registered migrations and report changed paths, backups, conflicts and missing input. Task completion retains its final health gate; cached database timing/history diagnostics remain informative without automatic cleanup.
- Sound opt-in during initialization and scoped CLI/MCP enable, disable, configure and hook installation. Atomic managed JSON overlays preserve existing executable project configuration; explicit global settings remain shared and project overrides are visible.
- Existing export files require explicit CLI `--force` or MCP `force: true`; a complete backup is written before replacement. JSON exports use workspace artifacts; SQL export retains explicit unsupported guidance.
- SQLite maintenance coordinates DB owners across processes and fences retired configurations. Migrations retain their source and verify a consistent snapshot under a native write barrier; reset clears workflow rows with a JSON backup while preserving the file/inode. Other live owners return an actionable busy result. Model setup rejects a requested provider that differs from the current provider without writing preferences.

- Optional local sounds for committed task completion, persisted health blockage, provider turn completion and independent requests for attention. A shared private, bounded SQLite ledger coordinates processes; explicit same-turn event correlation suppresses general completion only after successful specific playback. Health uses two sequential plays of one asset. Notifications are disabled by default and delivery failures preserve business results and protocol output.
- Explicit project hook installation/uninstallation for Cursor, Claude Code, Codex and OpenCode preserves custom hooks and native preferences. Provider payload/capability limits, manual native completion settings and an explicit attention command are documented; no universal question detection or audible-delivery guarantee is claimed.
- Four prepared PCM16 WAVs, their original CC0 license and provenance ship with the package. Asset paths resolve independently of the working directory; no runtime conversion or FFmpeg dependency is required.

### Fixed

- Build the advertised CommonJS index entry alongside the ESM CLI/library, so both package entry points can resolve notification assets and the native ledger.

## [3.0.0-rc.3]

### Runtime requirements

- Upgrade Node to match `>=22.14.0 <23 || >=23.6.0`: Node 22.14.0 or newer on 22.x, or Node 23.6.0 or newer. Earlier 23.x releases are excluded. The SQLite driver is now pinned to `better-sqlite3` 13.0.3, removing the deprecated `prebuild-install` dependency from its installation path. Native installation may require a build toolchain; see [runtime compatibility](README.md#compatibility-and-development) for installation caveats and the limits of platform verification.

### Changed

- `specs.list` returns valid documents alongside an always-present `diagnostics` array for invalid or ambiguous files, with paths relative to the configured docs directory. Filters and pagination do not hide diagnostics. `README.md` indexes are excluded case-insensitively. Other document reads, searches, validation and mutations retain strict validation; rejected writes leave files unchanged.
- All 18 CLI actions await asynchronous work and hooks through a shared Result boundary. Operational failures report a contextual diagnostic on stderr and exit nonzero. Fatal `ahk build --watch` rebuild errors report once, close the watcher and terminate; cancellation and health exit behavior remain intact. Update reporting is advisory, and JSON/stdio output stays free of CLI update banners.
- All 37 MCP tools share a Result boundary that preserves successful output validation, legacy text, `isError` and operational notices when an operation fails.

### Added

- Informational database latency notices observe actual driver calls, including reads and writes inside transactions. Normal DB-backed task/action/health responses consume memory only, without extra SQL or file-size probes. Schema setup, explicit diagnostic probes, inclusive transaction time and health scripts are excluded from timing; SQL and user data are not logged. Primary results, errors and health gates remain unchanged. CLI notices use stderr even with JSON output; `serve` delivers notices through MCP only. Filesystem tools receive no database notices.
- Optional `databaseDiagnostics` configuration can disable or tune bounded observation. Defaults classify calls taking at least 500 ms as slow, retain at most 128 samples within five minutes, and require **at least 10 samples, at least 3 slow calls, and at least 20% slow calls** before a notice. A ten-minute cooldown applies per connection. State is memory-only and does not persist across processes; short CLI sessions may produce no notice.
- `ahk doctor --db` and MCP `ahk.doctor` with `db: true` opt into database history diagnostics cached for five minutes. Ordinary doctor remains metadata-only. The diagnostic counts completed tasks whose `completed_at` is older than 90 days, including archived history; at least 1,000 is a manual retention-review heuristic. SQLite main/WAL size is optional context, and remote size may be unknown. A missing SQLite database is not created; CLI diagnostics use a read-only connection without schema migration or journal-mode changes. MCP reuses its server connection. Probe failures remain advisory.

History counts and file size do not establish the cause of latency or promise an improvement from cleanup. No automatic deletion, VACUUM or checkpoint runs. Preserve needed history before planning manual maintenance; archiving hides rows and does not shrink storage. See [database diagnostics and configuration](src/core/materializer/skills/ahk-docs/resources/maintenance.md#optional-database-diagnostics) for bounds, ownership and scan-cost caveats.

## [3.0.0-rc.2]

### Fixed

- Release-metadata CLI scalars now use plain text independent of terminal colors. ANSI sequences can no longer corrupt shell boolean checks, which could recreate an existing prepared tag or misclassify a prerelease.

## [3.0.0-rc.1]

### Breaking requirements

- The MCP runtime moves from the legacy SDK to `@modelcontextprotocol/server` 2.3.1 and its `McpServer` API, with Zod 4.6.5 tool contracts. This release requires Node `>=22.0.0`; the later 3.0.0-rc.3 requirement above is higher.

### Changed

- Zod tool definitions are the single source for advertised input schemas and executable input validation. Input/output contracts compile once at module initialization and are reused by registration and calls. Input admission preserves legacy coercion, recovery and missing/null/property-presence behavior; extra arguments are stripped.
- Successful structured outputs are schema-validated DTOs alongside the existing text response. Unknown DTO fields are stripped. Root arrays use an `items` envelope and null uses a `value` envelope in `structuredContent`; legacy text, errors and operational notices retain their existing form.
- Release preparation follows the manifest version with branch, channel and immutable-tag guards. Release candidates use npm's `rc` channel and GitHub prerelease status without becoming latest. The updated tooling keeps v2 maintenance on `v2` and v3 stable on `latest`; dry runs build and pack without authentication or publication. See [release-line guidance](README.md#release-lines) before preparing or backporting a release.

[3.0.0-rc.4]: https://github.com/enmanuelmag/agent-harness-kit/compare/v3.0.0-rc.3...v3.0.0-rc.4
[3.0.0-rc.3]: https://github.com/enmanuelmag/agent-harness-kit/compare/v3.0.0-rc.2...v3.0.0-rc.3
[3.0.0-rc.2]: https://github.com/enmanuelmag/agent-harness-kit/compare/v3.0.0-rc.1...v3.0.0-rc.2
[3.0.0-rc.1]: https://github.com/enmanuelmag/agent-harness-kit/compare/v2.36.2...v3.0.0-rc.1

[3.2.0]: https://github.com/enmanuelmag/agent-harness-kit/compare/v3.1.4...release/v3
[Unreleased]: https://github.com/enmanuelmag/agent-harness-kit/compare/v3.1.4...release/v3
