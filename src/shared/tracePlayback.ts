import { applyTraceEvent, type TraceEvent, type TraceNodeState } from './trace'

// 检查点按需建立并限制总状态数，避免用无限缓存换取拖动速度。
export class TracePlayback {
  private events: TraceEvent[] = []
  private base = new Map<string, TraceNodeState>()
  private checkpoints = new Map<number, Map<string, TraceNodeState>>()
  private position = -1
  private states = new Map<string, TraceNodeState>()

  reset(events: TraceEvent[], base = new Map<string, TraceNodeState>()) {
    this.events = events
    this.base = new Map(base)
    this.states = new Map(base)
    this.position = -1
    this.checkpoints.clear()
  }

  seek(target: number): Map<string, TraceNodeState> {
    target = Math.max(-1, Math.min(this.events.length - 1, Math.trunc(target)))
    let start = this.position <= target ? this.position : -1
    let state = this.position <= target ? this.states : this.base
    for (const [index, checkpoint] of this.checkpoints) {
      if (index <= target && index > start) {
        start = index
        state = checkpoint
      }
    }
    const next = new Map(state)
    for (let index = start + 1; index <= target; index++) {
      applyTraceEvent(next, this.events[index])
      if ((index + 1) % 512 === 0 && !this.checkpoints.has(index)) {
        this.checkpoints.set(index, new Map(next))
        let entries = [...this.checkpoints.values()].reduce((sum, item) => sum + item.size, 0)
        while (this.checkpoints.size > 32 || entries > 50000) {
          const oldest = this.checkpoints.keys().next().value!
          entries -= this.checkpoints.get(oldest)!.size
          this.checkpoints.delete(oldest)
        }
      }
    }
    this.states = next
    this.position = target
    return new Map(next)
  }
}
