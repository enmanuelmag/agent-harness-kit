import { Command, InvalidArgumentError } from 'commander'

import { runBuild } from '@/commands/build'
import { runCapabilities } from '@/commands/capabilities'
import { runCheck } from '@/commands/check'
import { runDashboard } from '@/commands/dashboard'
import { runDetect } from '@/commands/detect'
import { runDoctor } from '@/commands/doctor'
import { runEnvironment } from '@/commands/environment'
import { runExport } from '@/commands/export'
import { runHealth } from '@/commands/health'
import { runInit } from '@/commands/init'
import { runMigrate } from '@/commands/migrate'
import { runMigrateSpecs } from '@/commands/migrate-specs'
import { runMigrateStorage } from '@/commands/migrate-storage'
import { runReset } from '@/commands/reset'
import { runServe } from '@/commands/serve'
import { runStatus } from '@/commands/status'
import { runSync } from '@/commands/sync'
import { runTaskAdd, runTaskDone, runTaskEdit, runTaskList } from '@/commands/task/index'
import { reportCliAdvisory, runCliBoundary } from '@/core/cli-boundary'
import { isLocalInstallSatisfied } from '@/core/local-install-guard'
import { pkg } from '@/core/package-data'
import { isExecutableOnPath, printMissingGlobalBinaryWarning } from '@/core/path-probe'
import { capture } from '@/core/result'
import { checkForUpdate, printUpdateMessage } from '@/core/update-check'

import { notificationAttention, notificationConfigure, notificationEnable, notificationInstall, notificationProvider, notificationStatus, runNotificationInternal } from './commands/notifications'
import { withDatabaseNoticeSink } from './core/database-diagnostics'

const cwd = process.cwd()

/**
 * Strict CLI-boundary coercion for `--port`. Shared by every command that
 * accepts a port so the validation (and the user-facing error) is identical
 * everywhere. Rejects anything that is not a base-10 integer in 1..65535:
 *  - non-numeric ('abc'), empty/whitespace, and trailing garbage ('4242abc')
 *    are refused (plain `parseInt` would silently accept '4242abc' as 4242),
 *  - out-of-range values (0, negatives, 65536+) are refused.
 * Throwing commander's `InvalidArgumentError` makes commander print a clean
 * `error: option '--port <port>' argument '<val>' is invalid. …` and exit
 * non-zero with no stack trace.
 */
function parsePort(raw: string): number {
  const trimmed = raw.trim()
  const rangeHint = 'must be an integer between 1 and 65535'
  if (!/^\d+$/.test(trimmed)) {
    throw new InvalidArgumentError(`--port ${rangeHint} (received "${raw}").`)
  }
  const port = Number(trimmed)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new InvalidArgumentError(`--port ${rangeHint} (received "${raw}").`)
  }
  return port
}

const internalNotification = process.argv[2] === 'notifications' && ['hook', 'deliver'].includes(process.argv[3])
const updateCheck = capture(() => internalNotification ? null : checkForUpdate(pkg.version), 'update check')
let commandContext = 'ahk'

const program = new Command()

program
  .name('ahk')
  .description('agent-harness-kit — CLI scaffolding for multi-agent harness systems')
  .version(pkg.version, '-v, --version')

// ─── init ─────────────────────────────────────────────────────────────────────
program
  .command('init')
  .description('Scaffold a harness interactively in the current directory')
  .option('--adopt', 'Adopt an existing project, optionally selecting comma-separated providers')
  .option('--dry-run', 'Preview adoption without writing')
  .option('--yes', 'Confirm safe adoption changes')
  .option('--json', 'Output the adoption plan as JSON')
  .option('--name <name>', 'Project name (skip prompt)')
  .option(
    '--provider <provider>',
    'AI provider: claude-code | opencode | opencode-v2 | codex-cli | grok-cli | cursor (skip prompt)'
  )
  .option('--docs <path>', 'Docs folder path (skip prompt)')
  .option('--storage-scope <scope>', 'Storage scope: local | global (skip prompt)')
  .option('--notifications', 'Enable optional sounds (skip prompt)')
  .option('--no-notifications', 'Leave optional sounds disabled (skip prompt)')
  .option('--notification-hooks', 'Install project-local managed notification hooks (skip prompt)')
  .option('--no-notification-hooks', 'Skip managed notification hooks (skip prompt)')
  .option('--notification-scope <scope>', 'Sound settings scope: project | global')
  .action(async (opts) => {
    if (opts.adopt) return runEnvironment(cwd,'adopt',opts)
    if (opts.dryRun || opts.yes || opts.json) throw new Error('Use --adopt with these initialization options.')
    await runInit(cwd, opts)
  })

// ─── build ────────────────────────────────────────────────────────────────────
program
  .command('build')
  .description('Regenerate AGENTS.md and provider files from agent-harness-kit.config.ts')
  .option('--watch', 'Rebuild on config changes')
  .option(
    '--sync',
    'Sync tools: frontmatter in existing .claude/agents/*.md to match current permission constants'
  )
  .option(
    '--force',
    'Regenerate agent files that already exist, DESTROYING your customizations (a backup is written first). ' +
      'Without this flag, build only creates agent files that are missing and never modifies existing ones.'
  )
  .action(async (opts) => {
    await runBuild(cwd, opts)
  })

program
  .command('sync')
  .description('Safely synchronize generated files; existing agent files remain yours')
  .option('--force', 'Regenerate existing agent files (backs them up first)')
  .action(async (opts) => {
    await runSync(cwd, opts)
  })

for (const operation of ['upgrade','rollback'] as const) {
  const command = program.command(operation)
    .description(operation === 'upgrade' ? 'Update project resources using the installed templates' : 'Recover files from a generation backup')
    .option('--dry-run', 'Preview changes without writing')
    .option('--diff', 'Preview changed line ranges without printing private content')
    .option('--yes', 'Apply safe changes without prompting')
    .option('--json', 'Output as JSON')
  if (operation === 'rollback') command.option('--generation <id>', 'Select a specific generation backup')
  command.action(opts=>runEnvironment(cwd, operation, opts))
}

program
  .command('detect')
  .description('Inventory local project files without loading the project configuration')
  .option('--json', 'Output as JSON')
  .action(opts => runDetect(cwd, opts))

program
  .command('capabilities')
  .description('Inspect provider support and manual checks')
  .option('--provider <provider>', 'Limit the report to one provider')
  .option('--json', 'Output as JSON')
  .action(opts => runCapabilities(opts))

program
  .command('check')
  .description('Check generated project files without regenerating them')
  .option('--json', 'Output as JSON')
  .action(opts => runCheck(cwd, opts))

// ─── health ───────────────────────────────────────────────────────────────────
program
  .command('health')
  .description('Run health.sh and report result')
  .action(async () => {
    await runHealth(cwd)
  })

// ─── status ───────────────────────────────────────────────────────────────────
program
  .command('status')
  .description('Show task table and active actions')
  .option('--json', 'Output as JSON')
  .action(async (opts) => {
    await runStatus(cwd, opts)
  })

// ─── serve ────────────────────────────────────────────────────────────────────
program
  .command('serve')
  .description('Start the MCP server (stdio)')
  .option('--port <port>', 'Port hint stored in config (default: 3742)', parsePort)
  .action(async (opts) => {
    await runServe(cwd, { port: opts.port })
  })

// ─── task ─────────────────────────────────────────────────────────────────────
const task = program.command('task').description('Manage tasks')

task
  .command('add')
  .description('Add a task interactively')
  .action(async () => {
    await runTaskAdd(cwd)
  })

task
  .command('list')
  .description('List tasks')
  .option('--status <status>', 'Filter by status: pending | in_progress | done | blocked')
  .option('--archived', 'Show only archived tasks')
  .option('--include-archived', 'Include archived tasks in the list')
  .option('--json', 'Output as JSON')
  .action(async (opts) => {
    await runTaskList(cwd, opts)
  })

task
  .command('done <id|slug>')
  .description('Mark a task as done')
  .action(async (idOrSlug: string) => {
    await runTaskDone(cwd, idOrSlug)
  })

task
  .command('edit')
  .description('Edit a task interactively')
  .action(async () => {
    await runTaskEdit(cwd)
  })

// ─── dashboard ────────────────────────────────────────────────────────────────
program
  .command('dashboard')
  .description('Open web dashboard to visualize harness data')
  .option('-p, --port <port>', 'Port to listen on', parsePort, 4242)
  .option('--no-open', 'Do not open browser automatically')
  .action(async (opts: { port: number; open: boolean }) => {
    await runDashboard(cwd, { port: opts.port, open: opts.open })
  })

// ─── migrate ──────────────────────────────────────────────────────────────────
// `ahk migrate` is a pure router (no options/action of its own — commander
// does not reliably support an identical flag declared on both a parent
// command and its subcommand, see the argv rewrite below) with two
// subcommands:
//   - `migrate provider --to <x>` — migrate provider-specific scaffold files.
//   - `migrate storage [--force] [--dry-run]` — migrate harness DB storage
//     (local↔global scope, sqlite↔postgres/mysql). See migrate-storage.ts.
// `ahk migrate --to <x>` (no subcommand) and bare `ahk migrate` are kept as
// backward-compatible aliases for `migrate provider [--to <x>]` — see the
// argv rewrite just before `program.parse()` below.
const migrate = program
  .command('migrate')
  .description(
    'Migrate provider files to a different provider, or migrate harness storage (see subcommands)'
  )

migrate
  .command('provider')
  .description('Migrate provider-specific files to a different provider')
  .option(
    '--to <provider>',
    'Target provider: claude-code | opencode | opencode-v2 | codex-cli | grok-cli | cursor'
  )
  .option('--dry-run', 'Preview provider files and compatibility before migration')
  .option('--json', 'Print the migration preview as JSON (requires --dry-run)')
  .action(async (opts) => {
    await runMigrate(cwd, opts)
  })

migrate
  .command('storage')
  .description(
    'Migrate harness DB storage between local/global scope or sqlite/postgres/mysql, based on agent-harness-kit.config.ts vs the real current state'
  )
  .option('--force', 'Required to overwrite a non-empty destination (a backup is written first)')
  .option('--dry-run', 'Preview what would migrate without applying any changes')
  .action(async (opts) => {
    await runMigrateStorage(cwd, { force: opts.force, dryRun: opts['dry-run'] })
  })

migrate
  .command('specs')
  .description('Preview or explicitly migrate legacy docs/specs kinds to spec and spec-tech')
  .option('--apply', 'Apply the migration; without this flag the command is a dry run')
  .option('--dry-run', 'Explicitly request preview mode (the default)')
  .action(async (opts) => {
    if (opts.apply && opts['dry-run']) throw new Error('--apply and --dry-run cannot be combined.')
    await runMigrateSpecs(cwd, { apply: opts.apply, dryRun: opts['dry-run'] })
  })

// ─── export ───────────────────────────────────────────────────────────────────
program
  .command('export')
  .description('Export the database')
  .option('--sql', 'SQL dump')
  .option('--json', 'JSON export of tasks and actions')
  .option('--output <path>', 'Output file path (default: stdout)')
  .option('--force', 'Overwrite an existing export file only after creating a backup')
  .action(async (opts) => {
    await runExport(cwd, opts)
  })

// ─── reset ────────────────────────────────────────────────────────────────────
program
  .command('reset')
  .description('Reset/clear harness data (DB, agent files)')
  .option('--force', 'Skip confirmation prompts')
  .option(
    '--provider <claude-code|opencode|opencode-v2|codex-cli|grok-cli|cursor>',
    'Reset agent MD files for specified provider'
  )
  .action(async (opts) => {
    await runReset(cwd, opts)
  })

// ─── doctor ───────────────────────────────────────────────────────────────────
program
  .command('doctor')
  .description('Check lib version, agent files, and harness skills sync status')
  .option('--db', 'Inspect cached database history and storage diagnostics')
  .action(async (opts: { db?: boolean }) => {
    await runDoctor(cwd, opts)
  })

// ─── notifications ───────────────────────────────────────────────────────────
const notifications = program.command('notifications').description('Optional local sound notifications and provider hooks')
for (const verb of ['enable', 'disable']) notifications.command(verb).requiredOption('--scope <scope>', 'Explicit project or global scope').action(async (opts: { scope: 'project' | 'global' }) => {
  const result = await notificationEnable(cwd, opts.scope, verb === 'enable')
  process.stdout.write(JSON.stringify(result) + '\n')
  if (!result.ok) process.exitCode = 1
})
notifications.command('configure').requiredOption('--scope <scope>', 'Explicit project or global scope').option('--patch <json>', 'Settings JSON object').option('--unset <fields>', 'Comma-separated keys to restore inheritance').action(async (opts: { scope: 'project' | 'global'; patch?: string; unset?: string }) => {
  const result = await notificationConfigure(cwd, opts.scope, opts.patch ? JSON.parse(opts.patch) : undefined, opts.unset?.split(',').filter(Boolean))
  process.stdout.write(JSON.stringify(result) + '\n')
  if (!result.ok) process.exitCode = 1
})
notifications.command('status').option('--json', 'Print status JSON').action(async (opts: { json?: boolean }) => { await notificationStatus(cwd, opts.json) })
notifications.command('install').requiredOption('--provider <provider>', 'Provider', notificationProvider).action(async (opts: { provider: ReturnType<typeof notificationProvider> }) => { await notificationInstall(cwd, opts.provider) })
notifications.command('uninstall').requiredOption('--provider <provider>', 'Provider', notificationProvider).action(async (opts: { provider: ReturnType<typeof notificationProvider> }) => { await notificationInstall(cwd, opts.provider, true) })
program.command('notify').description('Emit an explicit workflow notification').command('attention').requiredOption('--request-id <id>', 'Stable identity for this request').action(async (opts: { requestId: string }) => { await notificationAttention(cwd, opts.requestId) })

// When the package is not available locally (and cwd is not the package's
// own repo), the generated MCP config launches the bare `ahk serve`
// command, so warn early (never block) if `ahk` is not resolvable on PATH
// and would therefore fail later at spawn time. This is purely
// informational — the command continues its normal flow regardless of the
// check's result.
program.hook('preAction', (_, actionCommand) => {
  const names: string[] = []
  for (let command: Command | null = actionCommand; command; command = command.parent)
    names.unshift(command.name())
  commandContext = names.join(' ')
  if (!isLocalInstallSatisfied(cwd)) {
    if (!isExecutableOnPath('ahk')) {
      printMissingGlobalBinaryWarning()
    }
  }
})

program.hook('postAction', async (_, actionCommand) => {
  // Protocol and JSON output must remain machine-readable. MCP delivers its
  // own update notices rather than a CLI banner on the stdio stream.
  if (actionCommand.name() === 'serve' || actionCommand.opts().json) return
  await reportCliAdvisory(updateCheck, (update) => {
    if (update) printUpdateMessage(update, cwd)
  })
})

// ─── backward-compat argv rewrite for `ahk migrate` ────────────────────────
// Bare `ahk migrate` and `ahk migrate --to <x>` (no subcommand token) must
// keep working exactly as before subcommands were introduced — rewrite them
// to `ahk migrate provider [--to <x>]` before commander parses argv.
// `ahk migrate provider ...` and `ahk migrate storage ...` are untouched.
function rewriteLegacyMigrateArgv(argv: string[]): string[] {
  const migrateIdx = argv.indexOf('migrate')
  if (migrateIdx === -1) return argv
  const next = argv[migrateIdx + 1]
  const isLegacyForm = next === undefined || next === '--to'
  if (!isLegacyForm) return argv
  const rewritten = [...argv]
  rewritten.splice(migrateIdx + 1, 0, 'provider')
  return rewritten
}

if (internalNotification) await runNotificationInternal(cwd, process.argv.slice(3))
else await runCliBoundary(
  () => withDatabaseNoticeSink(notice => {
    if (commandContext !== 'ahk serve') process.stderr.write(`[agent-harness-kit] ${notice.message}\n`)
  }, () => program.parseAsync(rewriteLegacyMigrateArgv(process.argv))),
  () => commandContext
)
