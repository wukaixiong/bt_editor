import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathKey, validateBtPath, validateConfigKind, validatePath } from './ipcValidation'

// 每个窗口独立授权，只接受系统文件对话框或历史记录授予的文件。
export class FileAccess {
  private files = new Map<string, string>()
  private workspaces = new Map<string, string>()

  async grantFile(value: unknown) {
    const filePath = validateBtPath(value)
    const realDirectory = await fs.realpath(dirname(filePath))
    await this.rejectSymlink(filePath)
    this.files.set(pathKey(filePath), realDirectory)
    this.workspaces.set(pathKey(dirname(filePath)), realDirectory)
    return filePath
  }

  async requireFile(value: unknown) {
    const filePath = validateBtPath(value)
    const grantedDirectory = this.files.get(pathKey(filePath))
    if (
      !grantedDirectory ||
      pathKey(await fs.realpath(dirname(filePath))) !== pathKey(grantedDirectory)
    ) {
      throw new Error('文件未授权，请先通过文件对话框打开或新建')
    }
    await this.rejectSymlink(filePath)
    return filePath
  }

  async configPath(workSpace: unknown, kind: unknown, allowMissing = false) {
    const realWorkspace = await this.requireWorkspace(validatePath(workSpace))
    const configFileNames = {
      composite: 'composite.json',
      task: 'task.json',
      decorator: 'decorator.json',
      service: 'service.json',
      'property-types': 'property_types.json'
    } as const
    const expected = join(realWorkspace, 'node_config', configFileNames[validateConfigKind(kind)])
    // 仅允许在已授权、非链接的配置目录中新建共享类型文件。
    if (allowMissing && kind === 'property-types') {
      if (pathKey(await fs.realpath(dirname(expected))) !== pathKey(dirname(expected)))
        throw new Error('节点配置不能通过符号链接访问其他文件')
      try {
        await fs.lstat(expected)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return expected
        throw error
      }
    }
    const actual = await fs.realpath(expected)
    if (pathKey(actual) !== pathKey(expected))
      throw new Error('节点配置不能通过符号链接访问其他文件')
    return actual
  }

  async forDocumentation(workspace: string) {
    const scoped = new FileAccess()
    scoped.workspaces.set(pathKey(workspace), await this.requireWorkspace(workspace))
    return scoped
  }

  private async requireWorkspace(workspace: string) {
    const realWorkspace = this.workspaces.get(pathKey(workspace))
    if (!realWorkspace || pathKey(await fs.realpath(workspace)) !== pathKey(realWorkspace)) {
      throw new Error('工作目录未授权')
    }
    return realWorkspace
  }

  private async rejectSymlink(filePath: string) {
    try {
      if ((await fs.lstat(filePath)).isSymbolicLink())
        throw new Error('不支持通过符号链接读写 BT 文件')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}
