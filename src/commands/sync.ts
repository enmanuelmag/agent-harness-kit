import { buildOnce } from './build'

export interface SyncOptions {
  force?: boolean
}

export async function runSync(cwd: string, opts: SyncOptions): Promise<void> {
  await buildOnce(cwd, opts.force)
}
