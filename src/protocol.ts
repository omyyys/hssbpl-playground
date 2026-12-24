export interface Run {
  id: number
  source: string
  stdin: string
  base: string
  interpreter: string
}

export type Reply = { id: number } & (
  | { type: 'running' }
  | { type: 'output', stdout: string, stderr: string }
  | { type: 'exit', code: number, elapsedMs: number }
  | { type: 'failure', message: string, elapsedMs?: number }
)
