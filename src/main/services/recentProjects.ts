import { promises as fs } from 'node:fs'
import { basename, dirname } from 'node:path'
import type { RecentBtProject } from '../../shared/ipc'
import { atomicWriteFile } from '../atomicWrite'
import { pathKey, validateBtPath } from '../ipcValidation'

export function createRecentProjectsService(storagePath: string) {
  let queue: Promise<unknown> = Promise.resolve()
  async function read(): Promise<RecentBtProject[]> {
    try {
      const content: unknown = JSON.parse(await fs.readFile(storagePath, 'utf8'))
      if (!Array.isArray(content)) return []
      return content
        .flatMap((item) => {
          try {
            const filePath = validateBtPath(item?.filePath)
            return [
              {
                filePath,
                workSpace: dirname(filePath),
                name: basename(filePath),
                lastOpenedAt: Number(item.lastOpenedAt) || 0
              }
            ]
          } catch {
            return []
          }
        })
        .slice(0, 20)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }
  function mutate(update: (items: RecentBtProject[]) => RecentBtProject[]) {
    const operation = queue.then(async () => {
      const items = update(await read())
      await fs.mkdir(dirname(storagePath), { recursive: true })
      await atomicWriteFile(storagePath, JSON.stringify(items, null, 2))
      return items
    })
    queue = operation.catch(() => {})
    return operation
  }
  return {
    async list() {
      await queue
      return read()
    },
    async latestWorkspace(): Promise<string | undefined> {
      await queue
      // 复用持久化的最近记录，重启后仍能定位；失效目录不影响文件对话框打开。
      try {
        const items = await read()
        for (const workSpace of new Set(items.map((item) => item.workSpace))) {
          try {
            if ((await fs.stat(workSpace)).isDirectory()) return workSpace
          } catch {
            // 目录可能已删除或暂时不可访问，继续尝试更早的工程。
          }
        }
      } catch (error) {
        console.warn('读取最近工程目录失败', error)
      }
      return undefined
    },
    add(filePath: string) {
      return mutate((items) =>
        [
          {
            filePath,
            workSpace: dirname(filePath),
            name: basename(filePath),
            lastOpenedAt: Date.now()
          },
          ...items.filter((item) => pathKey(item.filePath) !== pathKey(filePath))
        ].slice(0, 20)
      )
    },
    remove(filePath: string) {
      return mutate((items) => items.filter((item) => pathKey(item.filePath) !== pathKey(filePath)))
    },
    clear() {
      return mutate(() => [])
    }
  }
}
