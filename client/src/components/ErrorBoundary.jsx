import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Component } from 'react';
import { useLocation } from 'react-router-dom';
import { useI18n } from '../i18n/index.jsx';

function Fallback({ error, onRetry }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <span className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-red-50 text-red-600"><AlertTriangle className="size-7" aria-hidden /></span>
      <h2 className="text-xl font-semibold">{t('errorBoundary.title')}</h2>
      <p className="muted mt-2 text-sm">{t('errorBoundary.message')}</p>
      {import.meta.env.DEV && <pre className="mt-4 max-w-full overflow-auto rounded-lg bg-red-50 p-3 text-left text-xs text-red-800">{String(error?.message || error)}</pre>}
      <button type="button" onClick={onRetry} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-forest-700 px-4 py-2 text-sm font-medium text-white hover:bg-forest-800">
        <RefreshCw className="size-4" aria-hidden /> {t('common.tryAgain')}
      </button>
    </div>
  );
}

/**
 * Catches rendering errors in the part of the app below it, so one failing component shows a
 * message with "Try again" instead of unmounting the whole app (white screen).
 * The error is still logged to the console for debugging.
 */
class Boundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('UI error caught by ErrorBoundary:', error, info.componentStack);
  }

  componentDidUpdate(prev) {
    // Navigating to another page clears the error.
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (this.state.error) return <Fallback error={this.state.error} onRetry={() => this.setState({ error: null })} />;
    return this.props.children;
  }
}

export function ErrorBoundary({ children }) {
  const location = useLocation();
  return <Boundary resetKey={location.pathname}>{children}</Boundary>;
}
