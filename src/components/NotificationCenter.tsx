import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_NOTIFICATION_PREFS,
  buildNotifications,
  relativeTime,
  type AppNotification,
  type NotificationPrefs,
  type NotificationType,
} from '../notifications';
import type { Todo } from '../types';
import {
  IconActivity,
  IconAlert,
  IconBell,
  IconCheck,
  IconCheckCircle,
  IconClock,
  IconSliders,
  IconX,
} from './icons';

interface Props {
  todos: Todo[];
  onOpenTask: (id: string) => void;
}

const READ_KEY = 'mytodo.notifications.read';
const PREFS_KEY = 'mytodo.notifications.prefs';

const TYPE_ICON: Record<NotificationType, typeof IconBell> = {
  overdue: IconAlert,
  due: IconClock,
  completed: IconCheckCircle,
  update: IconActivity,
};

function loadRead(): string[] {
  try {
    const raw = window.localStorage.getItem(READ_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function loadPrefs(): NotificationPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      overdue: parsed.overdue !== false,
      due: parsed.due !== false,
      completed: parsed.completed !== false,
      update: parsed.update !== false,
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

export function NotificationCenter({ todos, onOpenTask }: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [showPrefs, setShowPrefs] = useState(false);
  const [readIds, setReadIds] = useState<string[]>(loadRead);
  const [prefs, setPrefs] = useState<NotificationPrefs>(loadPrefs);
  const rootRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => buildNotifications(todos, prefs), [todos, prefs]);
  const unread = useMemo(
    () => items.filter((item) => !readIds.includes(item.id)),
    [items, readIds],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(READ_KEY, JSON.stringify(readIds.slice(-400)));
    } catch {
      // Storage is optional; notifications still work for this session.
    }
  }, [readIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage failures.
    }
  }, [prefs]);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function toggleRead(id: string) {
    setReadIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function markAllRead() {
    setReadIds((current) => {
      const next = new Set(current);
      for (const item of items) next.add(item.id);
      return Array.from(next).slice(-400);
    });
  }

  function openItem(item: AppNotification) {
    setReadIds((current) => (current.includes(item.id) ? current : [...current, item.id]));
    setOpen(false);
    onOpenTask(item.todoId);
  }

  const visible = tab === 'unread' ? unread : items;

  return (
    <div className="notif" ref={rootRef}>
      <button
        type="button"
        className={`icon-btn topbar-icon notif-bell${open ? ' active' : ''}`}
        aria-label={
          unread.length > 0 ? `Notifications, ${unread.length} unread` : 'Notifications'
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
          setShowPrefs(false);
        }}
      >
        <IconBell />
        {unread.length > 0 && (
          <span className="notif-badge">{unread.length > 9 ? '9+' : unread.length}</span>
        )}
      </button>

      {open && (
        <div className="notif-pop" role="dialog" aria-label="Notifications">
          <div className="notif-head">
            <div>
              <strong>Notifications</strong>
              <span className="notif-head-count">
                {unread.length > 0 ? `${unread.length} unread` : 'All caught up'}
              </span>
            </div>
            <div className="notif-head-actions">
              <button
                type="button"
                className={`icon-btn${showPrefs ? ' active' : ''}`}
                aria-label="Notification preferences"
                title="Notification preferences"
                onClick={() => setShowPrefs((value) => !value)}
              >
                <IconSliders />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
              >
                <IconX />
              </button>
            </div>
          </div>

          {showPrefs ? (
            <div className="notif-prefs">
              <p className="notif-prefs-title">Show notifications for</p>
              {(
                [
                  ['overdue', 'Overdue tasks'],
                  ['due', 'Upcoming deadlines'],
                  ['completed', 'Completed tasks'],
                  ['update', 'Progress updates'],
                ] as Array<[keyof NotificationPrefs, string]>
              ).map(([key, label]) => (
                <label className="switch-row" key={key}>
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={prefs[key]}
                    onChange={() =>
                      setPrefs((current) => ({ ...current, [key]: !current[key] }))
                    }
                  />
                  <span className="switch" aria-hidden="true" />
                </label>
              ))}
              <p className="notif-prefs-hint">
                Preferences are stored on this device and apply instantly.
              </p>
            </div>
          ) : (
            <>
              <div className="notif-tabs" role="tablist" aria-label="Notification filters">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'all'}
                  className={tab === 'all' ? 'active' : ''}
                  onClick={() => setTab('all')}
                >
                  All <span>{items.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'unread'}
                  className={tab === 'unread' ? 'active' : ''}
                  onClick={() => setTab('unread')}
                >
                  Unread <span>{unread.length}</span>
                </button>
              </div>

              <div className="notif-list">
                {visible.length === 0 ? (
                  <div className="notif-empty">
                    <IconCheckCircle />
                    <p>{tab === 'unread' ? 'No unread notifications.' : 'Nothing to report yet.'}</p>
                    <span>Deadlines, completions and progress updates will appear here.</span>
                  </div>
                ) : (
                  visible.map((item) => {
                    const Icon = TYPE_ICON[item.type];
                    const isRead = readIds.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`notif-item ${item.type}${isRead ? ' read' : ''}`}
                      >
                        <button
                          type="button"
                          className="notif-item-main"
                          onClick={() => openItem(item)}
                        >
                          <span className="notif-icon" aria-hidden="true">
                            <Icon />
                          </span>
                          <span className="notif-copy">
                            <span className="notif-title">
                              {item.title}
                              {!isRead && <i className="notif-dot" aria-label="Unread" />}
                            </span>
                            <span className="notif-body">{item.body}</span>
                            <span className="notif-time">{relativeTime(item.at)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="notif-toggle"
                          title={isRead ? 'Mark as unread' : 'Mark as read'}
                          aria-label={isRead ? 'Mark as unread' : 'Mark as read'}
                          onClick={() => toggleRead(item.id)}
                        >
                          {isRead ? <IconBell /> : <IconCheck />}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="notif-foot">
                <button
                  type="button"
                  className="link-btn"
                  onClick={markAllRead}
                  disabled={unread.length === 0}
                >
                  Mark all as read
                </button>
                <span className="notif-foot-note">History kept on this device</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
