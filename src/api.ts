import type {
  ExistingPredictions,
  MlDraft,
  NewTodo,
  TaskAnalysis,
  Team,
  Todo,
  User,
} from './types';

export type TodoPatch = Partial<
  Pick<
    Todo,
    | 'text'
    | 'done'
    | 'priority'
    | 'category'
    | 'dueDate'
    | 'dueTime'
    | 'subtasks'
    | 'notes'
    | 'progress'
    | 'starred'
  >
>;

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let code: string | undefined;
    try {
      const data = (await response.json()) as { error?: string; code?: string };
      if (data.error) message = data.error;
      code = data.code;
    } catch {
      // Response was not JSON; keep the status message.
    }
    throw new ApiError(message, response.status, code);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function todoUrl(teamId?: string | null): string {
  return teamId ? `/api/todos?teamId=${encodeURIComponent(teamId)}` : '/api/todos';
}

export const api = {
  me: () => request<{ user: User }>('/api/auth/me'),
  login: (email: string, password: string) =>
    request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, password: string) =>
    request<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),

  teams: {
    list: () => request<Team[]>('/api/teams'),
    create: (name: string) =>
      request<Team>('/api/teams', {
        method: 'POST',
        body: JSON.stringify({ name }),
      }),
    invite: (teamId: string, email: string) =>
      request<{ status: 'added' | 'invited'; team: Team }>(
        `/api/teams/${encodeURIComponent(teamId)}/members`,
        { method: 'POST', body: JSON.stringify({ email }) },
      ),
    removeMember: (teamId: string, userId: string) =>
      request<{ team: Team }>(
        `/api/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
        { method: 'DELETE' },
      ),
    cancelInvite: (teamId: string, email: string) =>
      request<{ team: Team }>(
        `/api/teams/${encodeURIComponent(teamId)}/invites/${encodeURIComponent(email)}`,
        { method: 'DELETE' },
      ),
    leave: (teamId: string) =>
      request<void>(`/api/teams/${encodeURIComponent(teamId)}/leave`, { method: 'POST' }),
    remove: (teamId: string) =>
      request<void>(`/api/teams/${encodeURIComponent(teamId)}`, { method: 'DELETE' }),
  },

  ml: {
    analyze: (draft: MlDraft, signal?: AbortSignal) =>
      request<TaskAnalysis>('/api/ml/analyze', {
        method: 'POST',
        body: JSON.stringify(draft),
        signal,
      }),
    existing: (teamId: string | null, signal?: AbortSignal) =>
      request<ExistingPredictions>('/api/ml/existing-tasks', {
        method: 'POST',
        body: JSON.stringify({ teamId: teamId ?? '' }),
        signal,
      }),
    health: () =>
      request<{ status: string; configured: boolean; model_version?: string }>('/api/ml/health'),
    performance: () => request<Record<string, unknown>>('/api/ml/performance'),
  },

  list: (teamId?: string | null) => request<Todo[]>(todoUrl(teamId)),
  create: (todo: NewTodo) =>
    request<Todo>('/api/todos', {
      method: 'POST',
      body: JSON.stringify(todo),
    }),
  update: (id: string, patch: TodoPatch) =>
    request<Todo>(`/api/todos/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  remove: (id: string) =>
    request<void>(`/api/todos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  clearCompleted: (teamId?: string | null) =>
    request<{ removed: number }>(
      teamId
        ? `/api/todos/completed?teamId=${encodeURIComponent(teamId)}`
        : '/api/todos/completed',
      { method: 'DELETE' },
    ),
};
