import { Component, type ReactNode } from 'react'
import { logProblem } from '../lib/problems'
import { useApp } from '../store'

/**
 * Without this, one component that throws while rendering takes the whole screen with it: the TV shows black and it looks like
 * the app crashed. Here the error is logged and the app puts itself back on Home a moment later; if that keeps failing, it
 * says so and offers a restart.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; key: number }> {
  state = { error: null as Error | null, key: 0 }
  private fails: number[] = []
  private timer?: ReturnType<typeof setTimeout>

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    logProblem(error, 'screen')
    const now = Date.now()
    this.fails = [...this.fails.filter((t) => now - t < 60_000), now]
    // up to three quick recoveries a minute; then the person decides
    if (this.fails.length <= 3) this.timer = setTimeout(this.recover, 1500)
  }

  componentWillUnmount() {
    clearTimeout(this.timer)
  }

  recover = () => {
    // back to a known place: whatever was open may be what failed
    useApp.setState({ tab: 'home', detail: null, person: null, player: null, playerMini: false, sourceSheet: null })
    this.setState((s) => ({ error: null, key: s.key + 1 }))
  }

  render() {
    if (!this.state.error) return <div key={this.state.key} className="contents">{this.props.children}</div>
    return (
      <div className="fixed inset-0 z-[100] grid place-items-center bg-[#08080c] p-10 text-center text-white">
        <div className="max-w-xl">
          <h1 className="text-[28px] font-bold">Something went wrong</h1>
          <p className="mt-3 text-[16px] text-white/65">{this.fails.length <= 3 ? 'Lumen is putting itself back on Home…' : 'Lumen keeps running into the same problem.'}</p>
          <p className="mt-2 text-[13px] text-white/35">{this.state.error.message.slice(0, 160)}</p>
          <div className="mt-6 flex justify-center gap-3">
            <button autoFocus onClick={() => location.reload()} className="h-12 rounded-full bg-white px-7 text-[15px] font-semibold text-black">Restart Lumen</button>
            <button onClick={this.recover} className="h-12 rounded-full bg-white/15 px-7 text-[15px] font-semibold text-white">Try again</button>
          </div>
        </div>
      </div>
    )
  }
}
