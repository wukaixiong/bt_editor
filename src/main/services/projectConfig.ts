import { promises as fs } from 'node:fs'
import { join } from 'node:path'

const TEMPLATE_FILES = [
  'composite.json',
  'task.json',
  'decorator.json',
  'service.json',
  'property_types.json',
  'README.md'
] as const

async function hasConfigDirectory(path: string) {
  try {
    const stat = await fs.lstat(path)
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error('node_config 必须是普通文件夹，不能是文件或符号链接')
    }
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export async function ensureProjectConfig(
  workSpace: string,
  templateDirectory: string,
  confirmCreate: () => Promise<boolean>
): Promise<boolean> {
  const realWorkspace = await fs.realpath(workSpace)
  const target = join(realWorkspace, 'node_config')
  if (await hasConfigDirectory(target)) return true
  if (!(await confirmCreate())) return false
  if ((await fs.realpath(workSpace)) !== realWorkspace) {
    throw new Error('工程目录已发生变化，请重新打开')
  }
  if (await hasConfigDirectory(target)) return true

  // 先完整读取并校验发布模板，缺失或损坏时不创建半成品工程目录。
  const templates: Array<{ name: string; content: string }> = []
  for (const name of TEMPLATE_FILES) {
    const content = await fs.readFile(join(templateDirectory, name), 'utf8')
    if (name.endsWith('.json')) JSON.parse(content.replace(/^\uFEFF/, ''))
    templates.push({ name, content })
  }

  const staging = await fs.mkdtemp(join(realWorkspace, '.node_config-'))
  try {
    for (const { name, content } of templates) {
      await fs.writeFile(join(staging, name), content, { encoding: 'utf8', flag: 'wx' })
    }
    // 等待确认期间或生成模板时，其他窗口可能已创建目录；不覆盖其配置。
    if (await hasConfigDirectory(target)) return true
    try {
      await fs.rename(staging, target)
    } catch (error) {
      if (!(await hasConfigDirectory(target))) throw error
    }
    return true
  } finally {
    await fs.rm(staging, { recursive: true, force: true })
  }
}
