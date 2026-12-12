import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { runDetect } from '@/commands/detect'
import { detectEnvironment } from '@/core/detect-environment'

function project(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-detect-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  return {
    cwd,
    write(path: string, content = '') {
      mkdirSync(dirname(join(cwd, path)), { recursive: true })
      writeFileSync(join(cwd, path), content)
    },
  }
}

test('inventory works outside AHK and never imports project code or creates files', (t) => {
  const { cwd, write } = project(t)
  write('agent-harness-kit.config.ts', "throw new Error('should not run')")
  write('AGENTS.md')
  write('.agents/skills/shared/SKILL.md')
  const before = readdirSync(cwd, { recursive: true })
  assert.deepEqual(detectEnvironment(cwd), {
    providers: [],
    instructions: ['AGENTS.md'],
    configs: [],
    agents: [],
    skills: ['.agents/skills/shared/SKILL.md'],
    servers: [],
    warnings: [],
  })
  assert.deepEqual(readdirSync(cwd, { recursive: true }), before)
})

test('inventory reports local provider evidence, conflicts and paths without config values', (t) => {
  const { cwd, write } = project(t)
  write('.mcp.json', '{"mcpServers":{"tools":{"args":["secret"]}}}')
  write('.claude/skills/local/SKILL.md', 'secret')
  write('.cursor/skills/local/SKILL.md')
  write('.cursor/mcp.json', '{"mcpServers":{"tools":{"url":"secret"}}}')
  write(
    '.codex/config.toml',
    '[mcp_servers."search"]\nargs=["secret"]\n[mcp_servers."search".env]\nTOKEN="secret"'
  )
  write('.grok/config.toml', 's = """\n[mcp_servers.secret]\n"""\n[mcp_servers.docs]')
  write('.codex/agents/builder.toml')
  write(
    '.opencode/opencode.jsonc',
    '{// test\n"mcp":{"servers":{"example":{"command":["secret"]}}},}'
  )
  const report = detectEnvironment(cwd)
  assert.deepEqual(report.providers, [
    'claude-code',
    'codex-cli',
    'cursor',
    'grok-cli',
    'opencode-v2',
  ])
  assert.deepEqual(
    report.servers.map((s) => s.name),
    ['tools', 'search', 'tools', 'docs', 'example']
  )
  assert.deepEqual(report.agents, ['.codex/agents/builder.toml'])
  assert.match(report.warnings.join(' '), /Compare MCP definitions for tools/)
  assert.match(report.warnings.join(' '), /Compare copies of skill local/)
  assert.match(report.warnings.join(' '), /legacy role/)
  const lines: string[] = []
  t.mock.method(console, 'log', (line: string) => lines.push(line))
  runDetect(cwd, { json: true })
  assert.deepEqual(JSON.parse(lines[0]), report)
  runDetect(cwd, {})
  assert.doesNotMatch(lines.join(' '), /secret/)
})

test('ambiguous OpenCode layouts and malformed configs get actionable diagnostics', (t) => {
  const { cwd, write } = project(t)
  write('opencode.json', '{"mcp":{"docs":{"type":"local"}}}')
  assert.deepEqual(detectEnvironment(cwd).providers, ['opencode'])
  write('opencode.jsonc', '{"mcp":{"servers":{}}}')
  write('.mcp.json', '{"secret":')
  const report = detectEnvironment(cwd)
  assert.deepEqual(report.providers, ['claude-code', 'opencode-unknown'])
  assert.match(report.warnings.join(' '), /Confirm OpenCode/)
  assert.match(report.warnings.join(' '), /Cannot inspect .mcp.json/)
  assert.doesNotMatch(JSON.stringify(report), /secret/)
})

test('inventory skips symlinked directories', (t) => {
  const { cwd } = project(t)
  const outside = project(t)
  outside.write('agents/private.toml')
  outside.write('config.toml', '[mcp_servers.private]')
  symlinkSync(outside.cwd, join(cwd, '.codex'), 'junction')
  const report = detectEnvironment(cwd)
  assert.deepEqual(report.servers, [])
  assert.deepEqual(report.agents, [])
  assert.match(report.warnings.join(' '), /Skipped/)
})
