import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setCsrfToken, onUnauthorized } from './api/client';
import type { AuthResultDto, MfaChallengeResultDto, SessionDto, UserDto } from '@shared/api';
import { loginSchema, mfaChallengeSchema, registerSchema } from '@shared/api';
import type { z } from 'zod';

type LoginInput = z.input<typeof loginSchema>;
type MfaInput = z.input<typeof mfaChallengeSchema>;
type RegisterInput = z.input<typeof registerSchema>;
interface SessionState {
  user: UserDto | null;
  csrfToken: string | null;
  loading: boolean;
  error: Error | null;
  login: (input: LoginInput) => Promise<UserDto | MfaChallengeResultDto>;
  completeMfa: (input: MfaInput) => Promise<UserDto>;
  register: (input: RegisterInput) => Promise<UserDto | null>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  updateUser: (user: UserDto) => void;
}
const SessionContext = createContext<SessionState | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => api<SessionDto>('/auth/session'),
    staleTime: Infinity,
    retry: false,
  });
  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['session'] });
  }, [queryClient]);
  const updateUser = useCallback(
    (user: UserDto) => {
      queryClient.setQueryData<SessionDto>(['session'], { user, csrfToken: session.data?.csrfToken ?? null });
    },
    [queryClient, session.data?.csrfToken],
  );
  const accept = useCallback(
    (data: AuthResultDto) => {
      setCsrfToken(data.csrfToken);
      queryClient.setQueryData<SessionDto>(['session'], { user: data.user, csrfToken: data.csrfToken });
      queryClient.removeQueries({
        predicate: (query) => !['session', 'meta', 'programs', 'program'].includes(String(query.queryKey[0])),
      });
    },
    [queryClient],
  );
  const login = useCallback(
    async (input: LoginInput) => {
      const data = await api<AuthResultDto | MfaChallengeResultDto>('/auth/login', {
        method: 'POST',
        body: loginSchema.parse(input),
      });
      if ('mfaRequired' in data && data.mfaRequired) return data;
      accept(data as AuthResultDto);
      return (data as AuthResultDto).user;
    },
    [accept],
  );
  const completeMfa = useCallback(
    async (input: MfaInput) => {
      const data = await api<AuthResultDto>('/auth/mfa', {
        method: 'POST',
        body: mfaChallengeSchema.parse(input),
      });
      accept(data);
      return data.user;
    },
    [accept],
  );
  const register = useCallback(
    async (input: RegisterInput) => {
      const data = await api<AuthResultDto>('/auth/register', {
        method: 'POST',
        body: registerSchema.parse(input),
      });
      if (!data.user) return null;
      accept(data);
      return data.user;
    },
    [accept],
  );
  const logout = useCallback(async () => {
    try {
      await api<void>('/auth/logout', { method: 'POST' });
    } finally {
      setCsrfToken(null);
      queryClient.setQueryData<SessionDto>(['session'], { user: null, csrfToken: null });
      queryClient.clear();
    }
  }, [queryClient]);
  useEffect(() => {
    onUnauthorized(() => {
      queryClient.setQueryData<SessionDto>(['session'], { user: null, csrfToken: null });
    });
  }, [queryClient]);
  useEffect(() => {
    if (session.data) setCsrfToken(session.data.csrfToken);
  }, [session.data]);
  const value = useMemo(
    () => ({
      user: session.data?.user ?? null,
      csrfToken: session.data?.csrfToken ?? null,
      loading: session.isPending,
      error: session.error,
      login,
      completeMfa,
      register,
      logout,
      refresh,
      updateUser,
    }),
    [
      session.data,
      session.isPending,
      session.error,
      login,
      completeMfa,
      register,
      logout,
      refresh,
      updateUser,
    ],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside SessionProvider');
  return context;
}
interface Toast {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}
const ToastContext = createContext<{
  toast: (message: string, tone?: Toast['tone']) => void;
  apiError: (error: unknown) => void;
} | null>(null);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const toast = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    setItems((current) => [...current.slice(-2), { id: Date.now() + Math.random(), message, tone }]);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setItems([]), 5000);
  }, []);
  const apiError = useCallback(
    (error: unknown) =>
      toast(error instanceof Error ? error.message : 'Something went wrong. Please try again.', 'error'),
    [toast],
  );
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ToastContext.Provider value={{ toast, apiError }}>
      {children}
      <div className="toasts" aria-live="polite" aria-atomic="true">
        {items.map((item) => (
          <div className={`toast toast-${item.tone}`} key={item.id}>
            <span aria-hidden="true">
              {item.tone === 'success' ? '✓' : item.tone === 'error' ? '!' : 'i'}
            </span>
            <p>{item.message}</p>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
