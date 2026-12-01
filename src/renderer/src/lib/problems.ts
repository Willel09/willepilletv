// The last few things that went wrong in the app, kept on the device. A TV can't show a console, so Settings shows them
// (and "the app crashed" becomes something that can be read and fixed).
const KEY = 'lumen:problems'
export interface Problem {
  t: number
  msg: string
}

export const problems = (): Problem[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}

export function logProblem(error: unknown, where = '') {
  const e = error as { message?: string; stack?: string } | string | undefined
  const msg = `${where ? `${where}: ` : ''}${typeof e === 'string' ? e : e?.message ?? String(e)}${typeof e === 'object' && e?.stack ? ` @ ${e.stack.split('\n').slice(1, 3).join(' ').replace(/\s+/g, ' ').slice(0, 220)}` : ''}`.slice(0, 500)
  console.error('Lumen problem:', msg)
  try {
    const list = problems().filter((p) => p.msg !== msg)
    localStorage.setItem(KEY, JSON.stringify([...list, { t: Date.now(), msg }].slice(-5)))
  } catch {
    /* storage full: it is only a log */
  }
}

/** Errors nobody caught (a failed callback, a rejected promise) are logged instead of vanishing */
export function installProblemLog() {
  window.addEventListener('error', (e) => logProblem(e.error ?? e.message, 'error'))
  window.addEventListener('unhandledrejection', (e) => logProblem(e.reason, 'promise'))
}

export const clearProblems = () => {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nothing to clear */
  }
}
