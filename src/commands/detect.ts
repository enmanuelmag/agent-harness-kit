import { detectEnvironment } from '@/core/detect-environment'

export function runDetect(cwd: string, opts: { json?: boolean }): void {
  const report = detectEnvironment(cwd)
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  console.log('Project inventory (local files only)')
  for (const [key, items] of Object.entries(report)) {
    console.log(`${key} (${items.length})`)
    for (const item of items) {
      const text = typeof item === 'string' ? item : `${item.name} (${item.path})`
      console.log('  ' + JSON.stringify(text).slice(1, -1))
    }
  }
}
