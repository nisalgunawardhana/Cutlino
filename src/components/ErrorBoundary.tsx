// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React from 'react'

/** A crash in one screen shows a message and a way back instead of a blank page. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error(error, info.componentStack) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="dash"><div className="dash-inner">
        <h1>Something went wrong</h1>
        <div className="note err">{this.state.error.message}</div>
        <p className="muted">Your project is saved automatically. Reload to continue.</p>
        <div className="row">
          <button className="btn primary" onClick={() => location.reload()}>Reload</button>
          <button className="btn" onClick={() => { location.hash = '#/'; location.reload() }}>All projects</button>
        </div>
      </div></div>
    )
  }
}
