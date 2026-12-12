import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'

import type { ArchitectureRule, HarnessConfig } from '@/types'

function checkFields(value: unknown, path: string, fields: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${path} must be an object.`)
  }
  const unknown = Object.keys(value).find(key => !fields.includes(key))
  if (unknown !== undefined) throw new Error(`Unknown setting ${path}.${unknown}.`)
}

function checkText(text: unknown, path: string) {
  if (typeof text !== 'string' || !text.trim() || /[\r\n]/.test(text)) {
    throw new Error(`${path} must be a non-empty, single-line string.`)
  }
}

export function validateArchitecture(architecture: unknown): void {
  if (architecture === undefined) return
  checkFields(architecture, 'architecture', ['rules'])
  const { rules } = architecture
  if (rules === undefined) return
  if (!Array.isArray(rules)) throw new Error('architecture.rules must be an array.')

  const ids = new Set<string>()
  for (const [index, rule] of rules.entries()) {
    const path = `architecture.rules[${index}]`
    checkFields(rule, path, ['id', 'description', 'verification', 'severity', 'requiresReview'])
    const { id, description, verification, severity, requiresReview } = rule
    if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id)) {
      throw new Error(`${path}.id must start with a letter or digit and use letters, digits, dots, underscores or hyphens.`)
    }
    if (ids.has(id)) throw new Error(`${path}.id duplicates rule "${id}".`)
    ids.add(id)
    checkText(description, `${path}.description`)
    if (verification !== undefined) checkText(verification, `${path}.verification`)
    if (severity !== undefined && severity !== 'warning' && severity !== 'error') {
      throw new Error(`${path}.severity must be warning or error.`)
    }
    if (requiresReview !== undefined && typeof requiresReview !== 'boolean') {
      throw new Error(`${path}.requiresReview must be a boolean.`)
    }
  }
}

export function renderArchitecture(architecture: HarnessConfig['architecture']): string {
  if (!architecture?.rules?.length) return ''
  const items = architecture.rules.map(rule => {
    const severity = rule.severity ? ` [${rule.severity}]` : ''
    const review = rule.requiresReview ? ' Request independent review before closing every task.' : ''
    const enforcement = rule.severity === 'error' ? ' Native health proof is mandatory.' : ' Advisory guidance.'
    const verification = rule.verification ? `\n  Suggested verification: ${rule.verification}` : ''
    return `- \`${rule.id}\`${severity} ${rule.description}${enforcement}${review}${verification}`
  })
  return `## Architecture rules

Explorer identifies affected rules and Consultant compares options against them.
Engineer identifies applicable rules before editing. Record the rule ID, observed result and supporting paths or tests in the action evidence. Explain any unverified checks.
Reviewer compares the diff and evidence against those rules and records discrepancies.
Warnings and unmarked rules are advisory. AHK never executes verification text. For each error rule, the native health script must report one line per ID to \`$AHK_RULE_RESULTS\` (when set), e.g. \`rule-id=passed\` or \`rule-id=failed\`. Missing or failed mandatory proof blocks closure. Review requirements apply independently of severity.

${items.join('\n')}

`
}

export type RuleResult = { ruleId: string; status: 'passed' | 'failed' | 'pending' }

// Policy changes must invalidate existing proof without storing instructions
// or verification text in task records.
export function ruleDigest(rules: ArchitectureRule[]) {
  return createHash('sha256').update(JSON.stringify(rules.map(rule => [
    rule.id, rule.description, rule.verification, rule.severity, rule.requiresReview,
  ]))).digest('hex')
}

/** A dedicated, per-run channel keeps ordinary test logs out of the verdict.
 * Never accept arbitrary text as evidence, including duplicate passing rows. */
export function readRuleResults(path: string, rules: ArchitectureRule[]): RuleResult[] {
  const results = new Map<string, RuleResult['status']>()
  let text = ''
  try {
    const file = lstatSync(path, { throwIfNoEntry: false })
    if (file?.isFile() && file.size <= 64 * 1024) text = readFileSync(path, 'utf8')
  } catch {
    // Treat inaccessible results as missing. Only mandatory checks block closure.
  }
  for (const line of text.split(/\r?\n/)) {
    const clean = line.trim()
    if (!clean) continue
    const [id] = clean.split('=', 1)
    const valid = !results.has(id) && clean === id + '=passed'
    results.set(id, valid ? 'passed' : 'failed')
  }
  return rules.map(({ id }) => ({ ruleId: id, status: results.get(id) ?? 'pending' }))
}
