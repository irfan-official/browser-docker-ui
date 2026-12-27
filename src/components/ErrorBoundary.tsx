import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertIcon, RefreshIcon } from './Icons'

interface Props {
  children: ReactNode
  label?: string
}

interface State {
  hasError: boolean
  errorMessage: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    errorMessage: '',
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary${this.props.label ? `:${this.props.label}` : ''}]`, error, info)
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' })
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="panel empty-state" style={{ margin: 12 }}>
          <div className="empty-icon" style={{ color: 'var(--rose)', background: 'var(--rose-soft)' }}>
            <AlertIcon size={24} />
          </div>
          <h3>{this.props.label ? `${this.props.label} encountered an error` : 'Something went wrong'}</h3>
          <p className="mono" style={{ fontSize: 12, color: 'var(--text-3)', maxWidth: 520 }}>
            {this.state.errorMessage}
          </p>
          <button className="btn btn-primary btn-sm" onClick={this.handleReset}>
            <RefreshIcon size={14} /> Recover View
          </button>
        </div>
      )
    }

    return this.props.children
  }
}
