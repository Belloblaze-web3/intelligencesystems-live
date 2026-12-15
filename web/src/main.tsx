import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { BrandLockup } from './components/Logo';
import { SessionProvider, ToastProvider } from './contexts';
import './styles.css';
import './admin.css';
import './theme.css';

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) console.error('Academy rendering error', error, info.componentStack);
  }
  render() {
    if (this.state.error)
      return (
        <div className="boundary-error" role="alert">
          <a className="brand" href="/">
            <BrandLockup />
          </a>
          <span className="empty-icon" aria-hidden="true">
            !
          </span>
          <h1>A small glitch in the system.</h1>
          <p>
            The page could not finish loading. Your saved learning record is safe. Reload the page or return
            home to continue.
          </p>
          <div>
            <button className="button button-primary" type="button" onClick={() => window.location.reload()}>
              Reload the page
            </button>
            <a className="button button-outline" href="/">
              Return home
            </a>
          </div>
        </div>
      );
    return this.props.children;
  }
}
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
    mutations: { retry: 0 },
  },
});
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </SessionProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  </StrictMode>,
);
