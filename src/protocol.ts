export type Mode = 'interpreter' | 'compiler'

export interface Run {
  id: number
  mode: Mode
  source: string
  stdin: string
  base: string
}

export type Reply = { id: number } & (
  | { type: 'compiling' }
  | { type: 'running', compileMs?: number }
  | { type: 'output', stdout: string, stderr: string }
  | { type: 'exit', code: number, elapsedMs: number }
  | { type: 'failure', message: string, elapsedMs?: number }
)
