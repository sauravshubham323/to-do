import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, type TodoPatch } from './api';
import { AddTodoForm } from './components/AddTodoForm';
import { AuthScreen } from './components/AuthScreen';
import { BoardView } from './components/BoardView';
import { CalendarView } from './components/CalendarView';
import { ConfirmDialog, type ConfirmRequest } from './components/ConfirmDialog';
import { Dashboard } from './components/Dashboard';
import { FilterBar } from './components/FilterBar';
import { FocusView } from './components/FocusView';
import { SettingsView } from './components/SettingsView';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Sidebar } from './components/Sidebar';
import { TaskModal } from './components/TaskModal';
import { TeamPanel } from './components/TeamPanel';
import { TodoItem } from './components/TodoItem';
import { Topbar } from './components/Topbar';
import {
  IconAlert,
  IconCalendar,
  IconCheckCircle,
  IconClock,
  IconFilter,
  IconFlag,
  IconInbox,
  IconSort,
  IconStar,
  IconX,
} from './components/icons';
import { dueMoment, isOverdue, todayISO } from './date';
import { loadSettings, saveSettings, type AppSettings } from './settings';
import { completionStreak } from './stats';
import { applyTheme, persistTheme, resolveInitialTheme, type Theme } from './theme';
import type {
  Filter,
  NewTodo,
  Priority,
  RiskLevel,
  SortKey,
  TaskScope,
  Team,
  Todo,
  User,
  View,
} from './types';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

type EmptyKind = 'inbox' | 'check' | 'clock' | 'calendar' | 'star';

function emptyState(
  scope: TaskScope,
  filter: Filter,
  isTeam: boolean,
  filtering: boolean,
): { icon: EmptyKind; title: string; body: string } {
  if (filtering) {
    return {
      icon: 'inbox',
      title: 'No matching tasks',
      body: 'Try a different search, or clear the filters to see everything.',
    };
  }
  if (scope === 'today') {
    return {
      icon: 'clock',
      title: 'Today is clear',
      body: 'Nothing is due today and nothing is overdue. A good moment to plan ahead.',
    };
  }
  if (scope === 'upcoming') {
    return {
      icon: 'calendar',
      title: 'Nothing coming up',
      body: 'Give a task a due date and it will appear here.',
    };
  }
  if (scope === 'completed') {
    return {
      icon: 'check',
      title: 'Nothing completed yet',
      body: 'Finished tasks land here so you can see your progress.',
    };
  }
  if (scope === 'important') {
    return {
      icon: 'star',
      title: 'No starred tasks',
      body: 'Star a task from the list to keep it close at hand.',
    };
  }
  if (filter === 'pending') {
    return {
      icon: 'check',
      title: 'All caught up',
      body: 'There is nothing pending in this workspace.',
    };
  }
  if (filter === 'overdue') {
    return {
      icon: 'clock',
      title: 'Nothing overdue',
      body: 'Every task with a deadline is on schedule.',
    };
  }
  if (filter === 'done') {
    return {
      icon: 'check',
      title: 'No completed tasks',
      body: 'Complete a task and it will show up here.',
    };
  }
  if (isTeam) {
    return {
      icon: 'inbox',
      title: 'No team tasks yet',
      body: 'Add the first task for this team with the form above.',
    };
  }
  return {
    icon: 'inbox',
    title: 'Nothing here yet',
    body: 'Add your first task with the form above, or press N.',
  };
}

function EmptyIcon({ kind }: { kind: EmptyKind }) {
  if (kind === 'check') return <IconCheckCircle />;
  if (kind === 'clock') return <IconClock />;
  if (kind === 'calendar') return <IconCalendar />;
  if (kind === 'star') return <IconStar />;
  return <IconInbox />;
}

/** Builds a patch from the freshest copy of a task, so rapid edits never clobber each other. */
export type TodoUpdater = (todo: Todo) => TodoPatch;

type ModalState =
  | { mode: 'create'; date?: string }
  | { mode: 'edit'; todoId: string }
  | null;

const PRIORITY_RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

const SCOPE_TITLES: Record<TaskScope, string> = {
  all: 'My Tasks',
  today: 'Today',
  upcoming: 'Upcoming',
  completed: 'Completed',
  important: 'Important',
};

const SCOPE_SUBTITLES: Record<TaskScope, string> = {
  all: 'Search, filter and plan your work',
  today: 'Due today, plus anything overdue',
  upcoming: 'Deadlines after today',
  completed: 'Everything you have finished',
  important: 'Starred tasks you want to keep close',
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [notice, setNotice] = useState('');
  const [todos, setTodos] = useState<Todo[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamsReady, setTeamsReady] = useState(false);
  const [activeTeamId, setActiveTeamId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Shell state: destination, scope, search, filters and appearance.
  const [view, setView] = useState<View>('overview');
  const [scope, setScope] = useState<TaskScope>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('due');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [theme, setTheme] = useState<Theme>(() => resolveInitialTheme());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(
    null,
  );

  // ML risk scores for the unfinished tasks in the current scope.
  const [riskMap, setRiskMap] = useState<
    Record<string, { risk: RiskLevel; percent: number }>
  >({});
  const [insights, setInsights] = useState<'idle' | 'loading' | 'ready' | 'offline'>('idle');

  // Mirror of `todos` that is updated synchronously, so back-to-back edits see
  // the latest value instead of a stale render.
  const todosRef = useRef<Todo[]>([]);
  const writes = useRef(new Map<string, Promise<void>>());
  // The scope (personal or team) that async handlers should read/write.
  const activeTeamIdRef = useRef<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  function setList(next: Todo[]) {
    todosRef.current = next;
    setTodos(next);
  }

  const showToast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    applyTheme(theme);
    persistTheme(theme);
  }, [theme]);

  // Settings are local to this browser: persist them and apply reduced motion.
  useEffect(() => {
    saveSettings(settings);
    document.documentElement.dataset.reduceMotion = settings.reduceMotion ? 'true' : 'false';
  }, [settings]);

  const closeModal = useCallback(() => setModal(null), []);

  const handleApiError = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      setUser(null);
      setNotice('Your session expired. Please sign in again.');
      return;
    }
    setError(errorMessage(err));
  }, []);

  // Restore the signed-in user (if the session cookie is still valid).
  useEffect(() => {
    let cancelled = false;

    api
      .me()
      .then(({ user: me }) => {
        if (!cancelled) setUser(me);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setAuthReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Load the teams this account belongs to.
  useEffect(() => {
    if (!user) {
      setTeams([]);
      setTeamsReady(false);
      return;
    }

    let cancelled = false;
    setTeamsReady(false);

    api.teams
      .list()
      .then((list) => {
        if (!cancelled) setTeams(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) handleApiError(err);
      })
      .finally(() => {
        if (!cancelled) setTeamsReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [user, handleApiError]);

  // Load tasks for the active scope (personal tasks or one team's tasks).
  useEffect(() => {
    if (!user) {
      todosRef.current = [];
      setTodos([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');

    api
      .list(activeTeamId)
      .then((data) => {
        if (cancelled) return;
        todosRef.current = data;
        setTodos(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404 && activeTeamId) {
          // The team was deleted or we were removed from it.
          setActiveTeamId(null);
          activeTeamIdRef.current = null;
          api.teams
            .list()
            .then((list) => {
              if (!cancelled) setTeams(list);
            })
            .catch(() => undefined);
          return;
        }
        handleApiError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, activeTeamId, handleApiError]);

  // If a team disappears from the membership list, fall back to personal tasks.
  useEffect(() => {
    if (!teamsReady || !activeTeamId) return;
    if (!teams.some((team) => team.id === activeTeamId)) {
      activeTeamIdRef.current = null;
      setActiveTeamId(null);
    }
  }, [teams, teamsReady, activeTeamId]);

  const activeTeam = useMemo(
    () => (activeTeamId ? teams.find((team) => team.id === activeTeamId) ?? null : null),
    [teams, activeTeamId],
  );

  // Only the model-relevant fields of unfinished tasks should trigger a refresh.
  const pendingSignature = useMemo(
    () =>
      todos
        .filter((todo) => !todo.done)
        .map(
          (todo) =>
            `${todo.id}:${todo.text}:${todo.priority}:${todo.category}:${todo.dueDate}:${todo.createdAt}`,
        )
        .join('|'),
    [todos],
  );

  // Batch-score the unfinished tasks. Failure hides the badges instead of
  // showing stale or invented risk levels.
  useEffect(() => {
    if (!user || !pendingSignature) {
      setRiskMap({});
      setInsights('idle');
      return;
    }

    const controller = new AbortController();
    setInsights('loading');

    const timer = window.setTimeout(async () => {
      try {
        const result = await api.ml.existing(activeTeamId, controller.signal);
        if (controller.signal.aborted) return;
        const next: Record<string, { risk: RiskLevel; percent: number }> = {};
        for (const prediction of result.predictions) {
          next[prediction.id] = {
            risk: prediction.risk_level,
            percent: prediction.delay_probability * 100,
          };
        }
        setRiskMap(next);
        setInsights('ready');
      } catch {
        if (controller.signal.aborted) return;
        setRiskMap({});
        setInsights('offline');
      }
    }, 700);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [user, activeTeamId, pendingSignature]);

  const today = todayISO();
  const pendingCount = useMemo(() => todos.filter((todo) => !todo.done).length, [todos]);
  const doneCount = todos.length - pendingCount;
  const overdueCount = useMemo(() => todos.filter(isOverdue).length, [todos]);
  const percent = todos.length ? Math.round((doneCount / todos.length) * 100) : 0;
  const streak = useMemo(() => completionStreak(todos), [todos]);

  const scopeCounts = useMemo(
    () => ({
      pending: pendingCount,
      today: todos.filter(
        (todo) => !todo.done && (todo.dueDate === today || isOverdue(todo)),
      ).length,
      upcoming: todos.filter(
        (todo) => !todo.done && Boolean(todo.dueDate) && todo.dueDate > today,
      ).length,
      completed: doneCount,
      important: todos.filter((todo) => Boolean(todo.starred)).length,
    }),
    [todos, today, pendingCount, doneCount],
  );

  const categories = useMemo(
    () =>
      Array.from(new Set(todos.map((todo) => todo.category).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [todos],
  );

  // Sidebar "Projects": open tasks grouped by category.
  const projectList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const todo of todos) {
      if (todo.done) continue;
      const key = todo.category || 'Uncategorised';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 6);
  }, [todos]);

  const filtering =
    query.trim() !== '' || priorityFilter !== 'all' || categoryFilter !== 'all';

  const searched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return todos.filter((todo) => {
      if (priorityFilter !== 'all' && todo.priority !== priorityFilter) return false;
      if (categoryFilter !== 'all' && todo.category !== categoryFilter) return false;
      if (!needle) return true;
      return (
        todo.text.toLowerCase().includes(needle) ||
        (todo.category ?? '').toLowerCase().includes(needle) ||
        todo.notes.some((note) => note.text.toLowerCase().includes(needle))
      );
    });
  }, [todos, query, priorityFilter, categoryFilter]);

  // Sidebar scopes are saved views over the same task list.
  const scoped = useMemo(() => {
    if (scope === 'today') {
      return searched.filter(
        (todo) => !todo.done && (todo.dueDate === today || isOverdue(todo)),
      );
    }
    if (scope === 'upcoming') {
      return searched.filter(
        (todo) => !todo.done && Boolean(todo.dueDate) && todo.dueDate > today,
      );
    }
    if (scope === 'completed') return searched.filter((todo) => todo.done);
    if (scope === 'important') return searched.filter((todo) => Boolean(todo.starred));
    return searched;
  }, [searched, scope, today]);

  const visible = useMemo(() => {
    let list: Todo[];
    if (filter === 'pending') {
      list = scoped.filter((todo) => !todo.done);
    } else if (filter === 'overdue') {
      // Every overdue task, then the chosen sort decides the order. The default
      // "Due date" sort keeps the oldest deadline at the top.
      list = scoped.filter(isOverdue);
    } else if (filter === 'done') {
      list = scoped.filter((todo) => todo.done);
    } else {
      list = [...scoped];
    }

    if (sort === 'due') {
      list.sort((a, b) => {
        const aDue = dueMoment(a);
        const bDue = dueMoment(b);
        if (aDue !== null && bDue !== null) return aDue - bDue;
        if (aDue !== null) return -1;
        if (bDue !== null) return 1;
        return b.createdAt - a.createdAt;
      });
    } else if (sort === 'priority') {
      list.sort(
        (a, b) =>
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
          (dueMoment(a) ?? Number.MAX_SAFE_INTEGER) - (dueMoment(b) ?? Number.MAX_SAFE_INTEGER),
      );
    } else if (sort === 'created') {
      list.sort((a, b) => b.createdAt - a.createdAt);
    } else {
      list.sort((a, b) => a.text.localeCompare(b.text));
    }

    // Keep finished work at the bottom unless the user is browsing Completed.
    if (scope !== 'completed') {
      list.sort((a, b) => Number(a.done) - Number(b.done));
    }

    return list;
  }, [scoped, filter, sort, scope]);

  const filterCounts = useMemo(
    () => ({
      all: scoped.length,
      pending: scoped.filter((todo) => !todo.done).length,
      overdue: scoped.filter(isOverdue).length,
      done: scoped.filter((todo) => todo.done).length,
    }),
    [scoped],
  );

  async function reload() {
    try {
      const data = await api.list(activeTeamIdRef.current);
      todosRef.current = data;
      setTodos(data);
    } catch {
      // Keep the current list; the error banner already explains the failure.
    }
  }

  function queueWrite(id: string, patch: TodoPatch) {
    const previous = writes.current.get(id) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        const updated = await api.update(id, patch);
        // Only adopt the fields this patch touched, so a slower response cannot
        // roll back a newer local edit.
        const current = todosRef.current.map((todo) => {
          if (todo.id !== id) return todo;
          const confirmed: TodoPatch = {};
          for (const key of Object.keys(patch) as Array<keyof TodoPatch>) {
            Object.assign(confirmed, { [key]: updated[key] });
          }
          return { ...todo, ...confirmed };
        });
        setList(current);
      })
      .catch(async (err: unknown) => {
        handleApiError(err);
        await reload();
      });

    writes.current.set(id, next);
  }

  function handleUpdate(id: string, updater: TodoUpdater) {
    const current = todosRef.current.find((todo) => todo.id === id);
    if (!current) return;

    const patch = updater(current);
    setError('');
    setList(
      todosRef.current.map((todo) => (todo.id === id ? { ...todo, ...patch } : todo)),
    );
    if (!current.done && patch.done === true) showToast('Task completed.');
    if (current.done && patch.done === false) showToast('Task reopened.');
    queueWrite(id, patch);
  }

  function selectScope(teamId: string | null) {
    if (teamId === activeTeamIdRef.current) {
      setView('tasks');
      setScope('all');
      setSidebarOpen(false);
      return;
    }
    activeTeamIdRef.current = teamId;
    todosRef.current = [];
    setTodos([]);
    setFilter('all');
    setScope('all');
    setQuery('');
    setPriorityFilter('all');
    setCategoryFilter('all');
    setView('tasks');
    setActiveTeamId(teamId);
    setSidebarOpen(false);
  }

  async function handleAdd(input: NewTodo) {
    setError('');
    try {
      const created = await api.create({ ...input, teamId: activeTeamIdRef.current ?? '' });
      setList([created, ...todosRef.current]);
      showToast('Task created.');
    } catch (err) {
      handleApiError(err);
    }
  }

  async function handleDelete(id: string) {
    setError('');
    try {
      await api.remove(id);
      setList(todosRef.current.filter((item) => item.id !== id));
      showToast('Task deleted.');
    } catch (err) {
      handleApiError(err);
    }
  }

  async function handleClearCompleted() {
    setError('');
    try {
      const { removed } = await api.clearCompleted(activeTeamIdRef.current);
      if (removed > 0) {
        setList(todosRef.current.filter((item) => !item.done));
        showToast(
          removed === 1 ? '1 completed task cleared.' : `${removed} completed tasks cleared.`,
        );
      }
    } catch (err) {
      handleApiError(err);
    }
  }

  function requestDelete(id: string) {
    const todo = todosRef.current.find((item) => item.id === id);
    if (!todo) return;
    setConfirm({
      title: 'Delete this task?',
      body: `“${todo.text}” will be permanently removed from this workspace. This cannot be undone.`,
      confirmLabel: 'Delete task',
      tone: 'danger',
      onConfirm: () => handleDelete(id),
    });
  }

  function requestClearCompleted() {
    if (doneCount === 0) return;
    setConfirm({
      title: 'Clear completed tasks?',
      body: `${doneCount} completed task${
        doneCount === 1 ? '' : 's'
      } will be permanently removed from this workspace. This cannot be undone.`,
      confirmLabel: 'Clear completed',
      tone: 'danger',
      onConfirm: handleClearCompleted,
    });
  }

  function handleExport() {
    const payload = {
      exportedAt: new Date().toISOString(),
      workspace: activeTeam ? activeTeam.name : 'Personal',
      tasks: todos,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mytodo-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('Tasks exported.');
  }

  function replaceTeam(updated: Team) {
    setTeams((current) => current.map((team) => (team.id === updated.id ? updated : team)));
  }

  async function handleCreateTeam(name: string): Promise<boolean> {
    setError('');
    try {
      const team = await api.teams.create(name);
      setTeams((current) => [...current, team]);
      selectScope(team.id);
      return true;
    } catch (err) {
      handleApiError(err);
      return false;
    }
  }

  async function handleInvite(email: string): Promise<'added' | 'invited' | null> {
    const teamId = activeTeamIdRef.current;
    if (!teamId) return null;
    setError('');
    try {
      const { status, team } = await api.teams.invite(teamId, email);
      replaceTeam(team);
      return status;
    } catch (err) {
      handleApiError(err);
      return null;
    }
  }

  async function handleRemoveMember(userId: string) {
    const teamId = activeTeamIdRef.current;
    if (!teamId) return;
    setError('');
    try {
      const { team } = await api.teams.removeMember(teamId, userId);
      replaceTeam(team);
    } catch (err) {
      handleApiError(err);
    }
  }

  async function handleCancelInvite(email: string) {
    const teamId = activeTeamIdRef.current;
    if (!teamId) return;
    setError('');
    try {
      const { team } = await api.teams.cancelInvite(teamId, email);
      replaceTeam(team);
    } catch (err) {
      handleApiError(err);
    }
  }

  async function leaveTeam() {
    if (!activeTeam) return;
    setError('');
    try {
      await api.teams.leave(activeTeam.id);
      setTeams((current) => current.filter((team) => team.id !== activeTeam.id));
      selectScope(null);
    } catch (err) {
      handleApiError(err);
    }
  }

  async function deleteTeam() {
    if (!activeTeam) return;
    setError('');
    try {
      await api.teams.remove(activeTeam.id);
      setTeams((current) => current.filter((team) => team.id !== activeTeam.id));
      selectScope(null);
    } catch (err) {
      handleApiError(err);
    }
  }

  function requestLeaveTeam() {
    if (!activeTeam) return;
    setConfirm({
      title: 'Leave this team?',
      body: `You will lose access to “${activeTeam.name}” and its shared tasks.`,
      confirmLabel: 'Leave team',
      tone: 'danger',
      onConfirm: leaveTeam,
    });
  }

  function requestDeleteTeam() {
    if (!activeTeam) return;
    setConfirm({
      title: 'Delete this team?',
      body: `“${activeTeam.name}” and all of its tasks will be removed for every member. This cannot be undone.`,
      confirmLabel: 'Delete team',
      tone: 'danger',
      onConfirm: deleteTeam,
    });
  }

  function handleAuthenticated(nextUser: User) {
    setNotice('');
    setError('');
    setFilter('all');
    setScope('all');
    setQuery('');
    setPriorityFilter('all');
    setCategoryFilter('all');
    setView('overview');
    activeTeamIdRef.current = null;
    setActiveTeamId(null);
    setUser(nextUser);
  }

  async function handleSignOut() {
    setError('');
    try {
      await api.logout();
    } catch {
      // Sign out locally even if the request failed.
    }
    writes.current.clear();
    todosRef.current = [];
    setTodos([]);
    setTeams([]);
    setTeamsReady(false);
    activeTeamIdRef.current = null;
    setActiveTeamId(null);
    setFilter('all');
    setScope('all');
    setQuery('');
    setPriorityFilter('all');
    setCategoryFilter('all');
    setView('overview');
    setModal(null);
    setConfirm(null);
    setShortcutsOpen(false);
    setSidebarOpen(false);
    setUser(null);
  }

  const editingTodo = useMemo(
    () => (modal?.mode === 'edit' ? todos.find((todo) => todo.id === modal.todoId) ?? null : null),
    [modal, todos],
  );

  const openTaskById = useCallback((id: string) => {
    setModal({ mode: 'edit', todoId: id });
  }, []);

  function openCreate(date?: string) {
    setModal({ mode: 'create', date });
  }

  const navigate = useCallback((nextView: View, nextScope?: TaskScope) => {
    setView(nextView);
    if (nextView === 'tasks') {
      setScope(nextScope ?? 'all');
    } else {
      setScope('all');
    }
    setSidebarOpen(false);
  }, []);

  function selectCategory(category: string) {
    setCategoryFilter(category);
    setFilter('all');
    setScope('all');
    setQuery('');
    setView('tasks');
    setSidebarOpen(false);
  }

  function changeSearch(value: string) {
    setQuery(value);
    if (value.trim() && view !== 'tasks') {
      setScope('all');
      setView('tasks');
    }
  }

  // Keyboard shortcuts. They stay out of the way while a dialog is open and
  // while the user is typing in a field.
  useEffect(() => {
    if (!user) return;

    let gReady = false;
    let gTimer: number | null = null;

    function isTyping(target: EventTarget | null): boolean {
      const element = target as HTMLElement | null;
      if (!element) return false;
      const tag = element.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        element.isContentEditable
      );
    }

    function onKeyDown(event: KeyboardEvent) {
      if (modal || confirm) return;

      const meta = event.metaKey || event.ctrlKey;

      if (meta && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        const field = document.getElementById('global-search') as HTMLInputElement | null;
        field?.focus();
        field?.select();
        return;
      }

      if (meta && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        setTheme((current) => (current === 'dark' ? 'light' : 'dark'));
        return;
      }

      if (isTyping(event.target)) return;
      if (meta || event.altKey) return;

      if (gReady) {
        gReady = false;
        if (gTimer !== null) window.clearTimeout(gTimer);
        const map: Record<string, [View, TaskScope?]> = {
          d: ['overview'],
          t: ['tasks', 'all'],
          b: ['board'],
          c: ['calendar'],
          f: ['focus'],
          s: ['settings'],
        };
        const target = map[event.key.toLowerCase()];
        if (target) {
          event.preventDefault();
          navigate(target[0], target[1]);
        }
        return;
      }

      if (event.key.toLowerCase() === 'g') {
        gReady = true;
        if (gTimer !== null) window.clearTimeout(gTimer);
        gTimer = window.setTimeout(() => {
          gReady = false;
        }, 1200);
        return;
      }

      if (event.key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (event.key.toLowerCase() === 'n') {
        event.preventDefault();
        openCreate();
        return;
      }

      if (event.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (view === 'focus') {
          navigate('overview');
        }
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (gTimer !== null) window.clearTimeout(gTimer);
    };
  }, [user, modal, confirm, shortcutsOpen, view, navigate]);

  const viewTitle =
    view === 'overview'
      ? activeTeam
        ? activeTeam.name
        : 'Dashboard'
      : view === 'tasks'
        ? scope !== 'all'
          ? SCOPE_TITLES[scope]
          : activeTeam
            ? activeTeam.name
            : 'My Tasks'
        : view === 'board'
          ? 'Board'
          : view === 'calendar'
            ? 'Calendar'
            : view === 'focus'
              ? 'Focus'
              : 'Settings';

  const viewSubtitle =
    view === 'overview'
      ? activeTeam
        ? `${activeTeam.members.length} member${
            activeTeam.members.length === 1 ? '' : 's'
          } · shared workspace`
        : 'Your personal command centre'
      : view === 'tasks'
        ? scope !== 'all'
          ? SCOPE_SUBTITLES[scope]
          : activeTeam
            ? `${activeTeam.name} · ${activeTeam.members.length} member${
                activeTeam.members.length === 1 ? '' : 's'
              }`
            : SCOPE_SUBTITLES.all
        : view === 'board'
          ? 'Drag tasks across the flow'
          : view === 'calendar'
            ? 'Every deadline in one month view'
            : view === 'focus'
              ? 'One task at a time, on a real timer'
              : 'Preferences stored in this browser';

  const empty = emptyState(scope, filter, Boolean(activeTeam), filtering);

  if (!authReady) {
    return (
      <div className="boot-screen">
        <span className="boot-spinner" aria-hidden="true" />
        <p>Loading your workspace…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        notice={notice}
        theme={theme}
        onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
      />
    );
  }

  return (
    <div className={`shell${sidebarOpen ? ' sidebar-open' : ''}`}>
      <div
        className="sidebar-backdrop"
        aria-hidden="true"
        onClick={() => setSidebarOpen(false)}
      />

      <Sidebar
        user={user}
        teams={teams}
        activeTeamId={activeTeamId}
        view={view}
        scope={scope}
        counts={scopeCounts}
        categories={projectList}
        activeCategory={categoryFilter}
        onNavigate={navigate}
        onCategory={selectCategory}
        onSelectTeam={selectScope}
        onCreateTeam={handleCreateTeam}
        onSignOut={handleSignOut}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="main">
        <Topbar
          user={user}
          title={viewTitle}
          subtitle={viewSubtitle}
          search={query}
          onSearch={changeSearch}
          theme={theme}
          onToggleTheme={() =>
            setTheme((current) => (current === 'dark' ? 'light' : 'dark'))
          }
          todos={todos}
          onOpenTask={openTaskById}
          onNewTask={() => openCreate()}
          onOpenSidebar={() => setSidebarOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />

        <main className="app">
          {error && (
            <div className="error" role="alert">
              <IconAlert />
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
                <IconX />
              </button>
            </div>
          )}

          <div className="view-anim" key={view}>
            {view === 'overview' && (
              <Dashboard
                user={user}
                todos={todos}
                activeTeam={activeTeam}
                riskMap={riskMap}
                insights={insights}
                onOpenTask={openTaskById}
                onNewTask={() => openCreate()}
                onViewChange={navigate}
                onSelectFilter={setFilter}
              />
            )}

            {view === 'tasks' && (
              <>
                {activeTeam && (
                  <TeamPanel
                    team={activeTeam}
                    currentUser={user}
                    onInvite={handleInvite}
                    onRemoveMember={handleRemoveMember}
                    onCancelInvite={handleCancelInvite}
                    onLeave={async () => {
                      requestLeaveTeam();
                    }}
                    onDelete={async () => {
                      requestDeleteTeam();
                    }}
                  />
                )}

                <AddTodoForm
                  onAdd={handleAdd}
                  placeholder={
                    activeTeam ? `Add a task to ${activeTeam.name}…` : 'What needs to be done?'
                  }
                  defaultPriority={settings.defaultPriority}
                  defaultCategory={settings.defaultCategory}
                />

                <div className="progress" aria-hidden="true">
                  <i style={{ width: `${percent}%` }} />
                </div>

                <div className="toolbar">
                  <FilterBar value={filter} onChange={setFilter} counts={filterCounts} />
                  <div className="toolbar-right">
                    <label className="select-field" title="Sort tasks">
                      <IconSort />
                      <select
                        value={sort}
                        aria-label="Sort tasks"
                        onChange={(event) => setSort(event.target.value as SortKey)}
                      >
                        <option value="due">Due date</option>
                        <option value="priority">Priority</option>
                        <option value="created">Newest</option>
                        <option value="alpha">A–Z</option>
                      </select>
                    </label>
                    <label className="select-field" title="Filter by category">
                      <IconFilter />
                      <select
                        value={categoryFilter}
                        aria-label="Filter by category"
                        onChange={(event) => setCategoryFilter(event.target.value)}
                      >
                        <option value="all">All categories</option>
                        {categories.map((category) => (
                          <option key={category} value={category}>
                            {category}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="select-field" title="Filter by priority">
                      <IconFlag />
                      <select
                        value={priorityFilter}
                        aria-label="Filter by priority"
                        onChange={(event) =>
                          setPriorityFilter(event.target.value as 'all' | Priority)
                        }
                      >
                        <option value="all">Any priority</option>
                        <option value="high">High</option>
                        <option value="normal">Normal</option>
                        <option value="low">Low</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={requestClearCompleted}
                      disabled={doneCount === 0}
                    >
                      Clear completed
                    </button>
                  </div>
                </div>

                {insights === 'offline' && pendingCount > 0 && (
                  <p className="ml-offline-note" role="status">
                    ML insights offline — risk badges stay hidden until the prediction service is
                    reachable.
                  </p>
                )}

                {loading ? (
                  <ul className="task-list skeleton-list" aria-hidden="true">
                    {[0, 1, 2, 3].map((row) => (
                      <li key={row} className="task skeleton-row">
                        <span className="skeleton skeleton-check" />
                        <span className="skeleton-lines">
                          <span className="skeleton skeleton-line wide" />
                          <span className="skeleton skeleton-line" />
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : visible.length === 0 ? (
                  <div className="empty">
                    <span className="empty-icon" aria-hidden="true">
                      <EmptyIcon kind={empty.icon} />
                    </span>
                    <h3>{empty.title}</h3>
                    <p>{empty.body}</p>
                    <button type="button" className="btn-primary" onClick={() => openCreate()}>
                      Add a task
                    </button>
                  </div>
                ) : (
                  <ul className="task-list">
                    {visible.map((todo) => (
                      <TodoItem
                        key={todo.id}
                        todo={todo}
                        onUpdate={handleUpdate}
                        onDelete={requestDelete}
                        currentUserEmail={user.email}
                        showCreator={Boolean(activeTeam)}
                        risk={riskMap[todo.id]?.risk ?? null}
                        riskPercent={riskMap[todo.id]?.percent ?? null}
                        onOpen={(item) => openTaskById(item.id)}
                      />
                    ))}
                  </ul>
                )}

                <footer className="app-footer">
                  <span>
                    {pendingCount === 1 ? '1 task left' : `${pendingCount} tasks left`}
                    {overdueCount > 0 && (
                      <span className="footer-overdue"> · {overdueCount} overdue</span>
                    )}
                  </span>
                  <span className="hint">
                    {activeTeam
                      ? `Shared with ${activeTeam.members.length} member${
                          activeTeam.members.length === 1 ? '' : 's'
                        }`
                      : 'Private to you'}
                  </span>
                </footer>
              </>
            )}

            {view === 'board' && (
              <BoardView
                todos={searched}
                onUpdate={handleUpdate}
                onOpenTask={openTaskById}
                onNewTask={() => openCreate()}
              />
            )}

            {view === 'calendar' && (
              <CalendarView
                todos={todos}
                weekStartsMonday={settings.weekStartsMonday}
                onOpenTask={openTaskById}
                onCreateOnDate={(date) => openCreate(date)}
              />
            )}

            {view === 'focus' && (
              <FocusView
                todos={todos}
                focusMinutes={settings.focusMinutes}
                completedToday={streak.today}
                onUpdate={handleUpdate}
                onOpenTask={openTaskById}
                onNewTask={() => openCreate()}
                onExit={() => navigate('overview')}
              />
            )}

            {view === 'settings' && (
              <SettingsView
                user={user}
                theme={theme}
                onThemeChange={setTheme}
                settings={settings}
                onSettingsChange={setSettings}
                todos={todos}
                onExport={handleExport}
                onClearCompleted={requestClearCompleted}
                onOpenShortcuts={() => setShortcutsOpen(true)}
                onSignOut={handleSignOut}
              />
            )}
          </div>
        </main>
      </div>

      {modal && (modal.mode === 'create' || editingTodo) && (
        <TaskModal
          mode={modal.mode}
          todo={modal.mode === 'edit' ? editingTodo : null}
          defaultDate={modal.mode === 'create' ? modal.date : ''}
          defaultPriority={settings.defaultPriority}
          defaultCategory={settings.defaultCategory}
          onClose={closeModal}
          onCreate={handleAdd}
          onUpdate={handleUpdate}
          onDelete={requestDelete}
        />
      )}

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}

      {confirm && (
        <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
      )}

      {toast && (
        <div className={`toast ${toast.tone}`} role="status">
          {toast.tone === 'success' ? <IconCheckCircle /> : <IconAlert />}
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss message">
            <IconX />
          </button>
        </div>
      )}
    </div>
  );
}
