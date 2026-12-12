import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MAINTENANCE_TOOLS } from '@/core/maintenance-tools'

test('model management is absent from the public MCP tool inventory', () => {
  assert.equal(MAINTENANCE_TOOLS.some(tool => tool.name === 'ahk.models' || tool.name === 'ahk.models.apply_defaults'), false)
})
