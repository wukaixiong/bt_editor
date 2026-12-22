import { computed, ref } from 'vue'
import { debounce } from 'lodash-es'

interface HistoryManagerOptions<TSnapshot> {
  takeSnapshot: () => TSnapshot
  applySnapshot: (snapshot: TSnapshot) => void
  isSameSnapshot?: (a: TSnapshot, b?: TSnapshot) => boolean
  getSnapshotKey?: (snapshot: TSnapshot) => string
  afterReplay?: () => void
  maxLength?: number
  debounceWait?: number
}

export interface HistoryPatch {
  label?: string
  undo: () => void
  redo: () => void
}

type SnapshotHistoryEntry<TSnapshot> = {
  kind: 'snapshot'
  snapshot: TSnapshot
}

type PatchHistoryEntry = {
  kind: 'patch'
  patch: HistoryPatch
}

type HistoryEntry<TSnapshot> = SnapshotHistoryEntry<TSnapshot> | PatchHistoryEntry

export function createHistoryManager<TSnapshot>(options: HistoryManagerOptions<TSnapshot>) {
  const history: HistoryEntry<TSnapshot>[] = []
  const currentIndex = ref(-1)
  const savedSnapshot = ref<string | null>(null)
  const version = ref(0)
  const maxLength = options.maxLength ?? 50
  const debounceWait = options.debounceWait ?? 500
  const getSnapshotKey = options.getSnapshotKey ?? JSON.stringify
  let lastKnownSnapshot: TSnapshot | undefined

  const canUndo = computed(() => currentIndex.value > 0)
  const canRedo = computed(() => currentIndex.value < history.length - 1)
  const undoLabel = computed(() => getEntryLabel(history[currentIndex.value]))
  const redoLabel = computed(() => getEntryLabel(history[currentIndex.value + 1]))
  // 比较实际内容，避免撤销分支复用下标以及防抖尚未提交时误判为已保存。
  const hasUnsavedChanges = computed(
    () => savedSnapshot.value !== getSnapshotKey(options.takeSnapshot())
  )

  const isSameSnapshot =
    options.isSameSnapshot ??
    ((a: TSnapshot, b?: TSnapshot) => {
      if (b === undefined) return false
      return getSnapshotKey(a) === getSnapshotKey(b)
    })

  const getEntryLabel = (entry: HistoryEntry<TSnapshot> | undefined) =>
    entry?.kind === 'patch' ? entry.patch.label || '编辑内容' : entry ? '树结构' : ''

  const pushEntry = (entry: HistoryEntry<TSnapshot>) => {
    history.splice(currentIndex.value + 1)
    history.push(entry)
    currentIndex.value++

    trimHistory()
  }

  const saveSnapshot = () => {
    const snapshot = options.takeSnapshot()
    if (isSameSnapshot(snapshot, lastKnownSnapshot)) return

    pushEntry({
      kind: 'snapshot',
      snapshot
    })
    lastKnownSnapshot = snapshot
  }

  const recordPatch = (patch: HistoryPatch) => {
    debounceSaveSnapshot.flush()
    pushEntry({
      kind: 'patch',
      patch
    })
    lastKnownSnapshot = options.takeSnapshot()
  }

  const debounceSaveSnapshot = debounce(saveSnapshot, debounceWait)

  const commitChange = () => {
    debounceSaveSnapshot()
  }

  const commitChangeImmediately = () => {
    debounceSaveSnapshot.cancel()
    saveSnapshot()
  }

  const markSaved = (writtenSnapshot?: TSnapshot) => {
    debounceSaveSnapshot.flush()
    // 保存完成时可能已有新编辑，将其作为独立历史项，不能覆盖先前状态。
    saveSnapshot()
    const snapshot = options.takeSnapshot()
    lastKnownSnapshot = snapshot
    savedSnapshot.value = getSnapshotKey(writtenSnapshot ?? snapshot)
  }

  const resetToCurrentState = () => {
    debounceSaveSnapshot.cancel()
    history.length = 0
    currentIndex.value = -1
    savedSnapshot.value = null
    lastKnownSnapshot = undefined
    saveSnapshot()
    savedSnapshot.value = getSnapshotKey(options.takeSnapshot())
    version.value++
  }

  const reset = () => {
    debounceSaveSnapshot.cancel()
    history.length = 0
    currentIndex.value = -1
    savedSnapshot.value = getSnapshotKey(options.takeSnapshot())
    lastKnownSnapshot = undefined
    version.value++
  }

  const applyStateAtIndex = (targetIndex: number, updateVersion = true) => {
    if (targetIndex < 0) return false

    if (!replayStateAtIndex(targetIndex)) return false

    lastKnownSnapshot = options.takeSnapshot()
    if (updateVersion) version.value++

    return true
  }

  const undo = () => {
    debounceSaveSnapshot.flush()
    if (!canUndo.value) return false

    const targetIndex = currentIndex.value - 1
    if (!applyStateAtIndex(targetIndex)) return false

    currentIndex.value = targetIndex
    return true
  }

  const redo = () => {
    debounceSaveSnapshot.flush()
    if (!canRedo.value) return false

    const targetIndex = currentIndex.value + 1
    if (!applyStateAtIndex(targetIndex)) return false

    currentIndex.value = targetIndex
    return true
  }

  const replayStateAtIndex = (targetIndex: number) => {
    let snapshotIndex = targetIndex
    while (snapshotIndex >= 0 && history[snapshotIndex]?.kind !== 'snapshot') {
      snapshotIndex--
    }

    const snapshotEntry = history[snapshotIndex]
    if (snapshotEntry?.kind !== 'snapshot') return false

    options.applySnapshot(snapshotEntry.snapshot)

    for (let index = snapshotIndex + 1; index <= targetIndex; index++) {
      const entry = history[index]
      if (entry?.kind === 'patch') {
        entry.patch.redo()
      }
    }

    options.afterReplay?.()
    return true
  }

  // 外部配置更新后，当前状态可能多出参数定义，但用户尚未保存文档。
  // 只刷新基准，不新增历史项，也不改变已经保存的内容指纹。
  const refreshCurrentState = () => {
    lastKnownSnapshot = options.takeSnapshot()
    version.value++
  }

  const trimHistory = () => {
    while (history.length > maxLength && history.length > 1) {
      if (!squashOldestStep()) break
    }
  }

  const squashOldestStep = () => {
    if (history.length <= 1) return false

    const currentSnapshot = options.takeSnapshot()
    const currentLastKnownSnapshot = lastKnownSnapshot
    const squashedSnapshot = getSnapshotAtIndex(1)
    if (!squashedSnapshot) return false

    options.applySnapshot(currentSnapshot)
    lastKnownSnapshot = currentLastKnownSnapshot

    history.splice(0, 2, {
      kind: 'snapshot',
      snapshot: squashedSnapshot
    })
    currentIndex.value = Math.max(0, currentIndex.value - 1)
    return true
  }

  const getSnapshotAtIndex = (targetIndex: number) => {
    const snapshotEntryIndex = findSnapshotEntryIndex(targetIndex)
    if (snapshotEntryIndex >= 0) {
      if (!replayStateAtIndex(targetIndex)) return undefined
      return options.takeSnapshot()
    }

    return synthesizeSnapshotWithPatchUndo(targetIndex)
  }

  const findSnapshotEntryIndex = (targetIndex: number) => {
    let snapshotIndex = targetIndex
    while (snapshotIndex >= 0 && history[snapshotIndex]?.kind !== 'snapshot') {
      snapshotIndex--
    }

    return snapshotIndex
  }

  const synthesizeSnapshotWithPatchUndo = (targetIndex: number) => {
    if (targetIndex < 0 || targetIndex > currentIndex.value) return undefined

    const currentSnapshot = options.takeSnapshot()
    for (let index = currentIndex.value; index > targetIndex; index--) {
      const entry = history[index]
      if (entry?.kind === 'patch') {
        entry.patch.undo()
      } else if (entry?.kind === 'snapshot') {
        options.applySnapshot(entry.snapshot)
      }
    }

    options.afterReplay?.()
    const snapshot = options.takeSnapshot()
    options.applySnapshot(currentSnapshot)
    return snapshot
  }

  return {
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    hasUnsavedChanges,
    version,
    saveSnapshot,
    recordPatch,
    commitChange,
    commitChangeImmediately,
    markSaved,
    resetToCurrentState,
    reset,
    refreshCurrentState,
    undo,
    redo
  }
}
