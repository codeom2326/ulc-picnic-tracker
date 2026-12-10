import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import 'leaflet/dist/leaflet.css'
import './style.css'

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <main style={{ padding: 24 }}>
          <section className="panel">
            <h1>Something went wrong</h1>
            <p className="muted">{this.state.error?.message || 'Unexpected display error.'}</p>
            <button
              type="button"
              className="primary-maroon"
              onClick={() => {
                try {
                  sessionStorage.clear()
                } catch {}
                location.reload()
              }}
            >
              Reset &amp; Reload
            </button>
          </section>
        </main>
      )
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
)
