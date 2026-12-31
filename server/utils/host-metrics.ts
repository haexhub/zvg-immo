// Memory, load and disk of the host. Inside the container /proc and statfs
// report the host's values, so no host-side reporter is needed.

import { readFile, statfs } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join } from 'node:path'

export interface HostMetrics {
  disk: { total: number; used: number } | null
  memory: { total: number; used: number } | null
  swap: { total: number; used: number } | null
  load: { load15: number; cores: number } | null
}

export function parseMeminfo(text: string): Pick<HostMetrics, 'memory' | 'swap'> {
  const bytes = (key: string): number | null => {
    const match = text.match(new RegExp(`^${key}:\\s+(\\d+) kB`, 'm'))
    return match ? Number(match[1]) * 1024 : null
  }
  const pair = (totalKey: string, freeKey: string) => {
    const total = bytes(totalKey)
    const free = bytes(freeKey)
    return total == null || free == null ? null : { total, used: total - free }
  }
  return { memory: pair('MemTotal', 'MemAvailable'), swap: pair('SwapTotal', 'SwapFree') }
}

export function parseLoad15(text: string): number | null {
  const value = Number(text.trim().split(/\s+/)[2])
  return Number.isFinite(value) ? value : null
}

export async function readHostMetrics(): Promise<HostMetrics> {
  const [meminfo, loadavg, disk] = await Promise.all([
    readFile('/proc/meminfo', 'utf8').catch(() => null),
    readFile('/proc/loadavg', 'utf8').catch(() => null),
    // Used and available as df counts them: blocks reserved for root are neither.
    statfs(join(process.cwd(), '.cache_zvg')).catch(() => statfs(process.cwd())).then((fs) => {
      const used = (fs.blocks - fs.bfree) * fs.bsize
      return { used, total: used + fs.bavail * fs.bsize }
    }).catch(() => null),
  ])
  const load15 = loadavg == null ? null : parseLoad15(loadavg)
  return {
    disk,
    ...(meminfo == null ? { memory: null, swap: null } : parseMeminfo(meminfo)),
    load: load15 == null ? null : { load15, cores: cpus().length },
  }
}
