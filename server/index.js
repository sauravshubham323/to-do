import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import { createStore } from './store.js';

const scrypt = promisify(crypto.scrypt);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Optional .env next to package.json. Existing environment variables win.
try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  // No .env file is fine; the server uses defaults.
}

const DATA_DIR = path.join(__dirname, 'data');
const TODOS_FILE = path.join(DATA_DIR, 'todos.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const TEAMS_FILE = path.join(DATA_DIR, 'teams.json');
const DIST_DIR = path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT) || 3001;

// ML inference service (FastAPI on Hugging Face Spaces or localhost).
const ML_API_BASE_URL = (process.env.ML_API_BASE_URL || '').trim().replace(/\/+$/, '');
const ML_API_KEY = (process.env.ML_API_KEY || '').trim();
const ML_TIMEOUT_MS = Math.max(1000, Number(process.env.ML_TIMEOUT_MS) || 60000);
const ML_RETRY_DELAY_MS = Math.max(0, Number(process.env.ML_RETRY_DELAY_MS) || 800);
const ML_BATCH_LIMIT = 100;

const PRIORITIES = new Set(['low', 'normal', 'high']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SESSION_COOKIE = 'todo_session';
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000; // 30 days
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;
const TEAM_NAME_MAX = 60;
const TEAM_MEMBER_MAX = 50;

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

// Express 4 does not forward rejected async handlers to the error middleware.
// Wrap them so a database hiccup returns a 500 instead of hanging the request.
const wrapAsync = (handler) =>
  typeof handler === 'function'
    ? function wrapped(req, res, next) {
        try {
          const result = handler(req, res, next);
          if (result && typeof result.then === 'function') result.catch(next);
        } catch (error) {
          next(error);
        }
      }
    : handler;

for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const register = app[method].bind(app);
  app[method] = (route, ...handlers) => register(route, ...handlers.map(wrapAsync));
}

/* ---------- Data helpers ---------- */

// Function declarations are hoisted, so the normalizers below can be passed here.
const store = createStore({
  dataDir: DATA_DIR,
  documents: {
    todos: { file: TODOS_FILE, normalize: normalizeTodo },
    users: { file: USERS_FILE, normalize: normalizeUser, resetCorrupt: false },
    sessions: { file: SESSIONS_FILE, normalize: normalizeSession },
    teams: { file: TEAMS_FILE, normalize: normalizeTeam },
  },
});

const loadTodos = () => store.read('todos');
const loadUsers = () => store.read('users');
const loadSessions = () => store.read('sessions');
const loadTeams = () => store.read('teams');

/* ---------- Normalizers ---------- */

function normalizeTodo(value) {
  if (!value || typeof value !== 'object' || typeof value.text !== 'string') return null;
  const text = value.text.trim().slice(0, 200);
  if (!text) return null;
  const done = Boolean(value.done);
  const dueDate =
    typeof value.dueDate === 'string' && DATE_RE.test(value.dueDate) ? value.dueDate : '';
  const dueTime =
    dueDate && typeof value.dueTime === 'string' && TIME_RE.test(value.dueTime)
      ? value.dueTime
      : '';
  return {
    id: typeof value.id === 'string' && value.id ? value.id : crypto.randomUUID(),
    userId: typeof value.userId === 'string' ? value.userId : '',
    teamId: typeof value.teamId === 'string' ? value.teamId : '',
    text,
    done,
    priority: PRIORITIES.has(value.priority) ? value.priority : 'normal',
    category: cleanCategory(value.category),
    dueDate,
    dueTime,
    createdAt: Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
    completedAt: done && Number.isFinite(value.completedAt) ? value.completedAt : null,
    subtasks: normalizeSubtasks(value.subtasks),
    notes: normalizeNotes(value.notes),
    progress: cleanProgress(value.progress),
    starred: Boolean(value.starred),
  };
}

function normalizeUser(value) {
  if (!value || typeof value !== 'object') return null;
  const email = cleanEmail(value.email);
  const salt = typeof value.salt === 'string' ? value.salt : '';
  const passwordHash = typeof value.passwordHash === 'string' ? value.passwordHash : '';
  if (!email || !salt || !passwordHash) return null;
  return {
    id: typeof value.id === 'string' && value.id ? value.id : crypto.randomUUID(),
    email,
    salt,
    passwordHash,
    createdAt: Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
  };
}

function normalizeSession(value) {
  if (!value || typeof value !== 'object') return null;
  const tokenHash = typeof value.tokenHash === 'string' ? value.tokenHash : '';
  const userId = typeof value.userId === 'string' ? value.userId : '';
  const expiresAt = Number.isFinite(value.expiresAt) ? value.expiresAt : 0;
  if (!tokenHash || !userId || expiresAt <= Date.now()) return null;
  return {
    tokenHash,
    userId,
    createdAt: Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
    expiresAt,
  };
}

function normalizeTeam(value) {
  if (!value || typeof value !== 'object') return null;
  const name = cleanTeamName(value.name);
  const ownerId = typeof value.ownerId === 'string' ? value.ownerId : '';
  if (!name || !ownerId) return null;

  const members = Array.isArray(value.members)
    ? value.members
        .map((member) => {
          if (!member || typeof member !== 'object') return null;
          const userId = typeof member.userId === 'string' ? member.userId : '';
          if (!userId) return null;
          return {
            userId,
            role: member.role === 'owner' ? 'owner' : 'member',
            joinedAt: Number.isFinite(member.joinedAt) ? member.joinedAt : Date.now(),
          };
        })
        .filter(Boolean)
    : [];

  if (!members.some((member) => member.userId === ownerId)) {
    members.unshift({ userId: ownerId, role: 'owner', joinedAt: Date.now() });
  }

  const invites = Array.isArray(value.invites)
    ? [...new Set(value.invites.map(cleanEmail).filter(Boolean))]
    : [];

  return {
    id: typeof value.id === 'string' && value.id ? value.id : crypto.randomUUID(),
    name,
    ownerId,
    createdAt: Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
    members,
    invites,
  };
}

/* ---------- Input cleaning ---------- */

function cleanText(value) {
  return typeof value === 'string' ? value.trim().slice(0, 200) : '';
}

function cleanPriority(value) {
  return PRIORITIES.has(value) ? value : 'normal';
}

function cleanCategory(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, 60);
}

function cleanDueDate(value) {
  return typeof value === 'string' && DATE_RE.test(value) ? value : '';
}

function cleanDueTime(value) {
  return typeof value === 'string' && TIME_RE.test(value) ? value : '';
}

function cleanProgress(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function cleanEmail(value) {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : '';
}

function cleanTeamName(value) {
  if (typeof value !== 'string') return '';
  const name = value.trim().replace(/\s+/g, ' ').slice(0, TEAM_NAME_MAX);
  return name.length >= 2 ? name : '';
}

function passwordProblem(value) {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN) {
    return `Password must be at least ${PASSWORD_MIN} characters.`;
  }
  if (value.length > PASSWORD_MAX) {
    return `Password must be at most ${PASSWORD_MAX} characters.`;
  }
  return '';
}

function normalizeSubtasks(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const text = typeof item.text === 'string' ? item.text.trim().slice(0, 200) : '';
      if (!text) return null;
      return {
        id: typeof item.id === 'string' && item.id ? item.id : crypto.randomUUID(),
        text,
        done: Boolean(item.done),
      };
    })
    .filter(Boolean)
    .slice(0, 100);
}

function normalizeNotes(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const text = typeof item.text === 'string' ? item.text.trim().slice(0, 1000) : '';
      if (!text) return null;
      return {
        id: typeof item.id === 'string' && item.id ? item.id : crypto.randomUUID(),
        text,
        createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
        progress: cleanProgress(item.progress),
      };
    })
    .filter(Boolean)
    .slice(0, 300);
}

/* ---------- Passwords and sessions ---------- */

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return { salt, passwordHash: derived.toString('hex') };
}

// Used when the email is unknown, so a failed login takes the same time either way.
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');

async function passwordMatches(password, user) {
  const derived = await scrypt(password, user.salt, 64);
  const stored = Buffer.from(user.passwordHash, 'hex');
  if (stored.length !== derived.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function publicUser(user) {
  return { id: user.id, email: user.email, createdAt: user.createdAt };
}

function publicTeam(team, userList) {
  const byId = new Map(userList.map((user) => [user.id, user]));
  return {
    id: team.id,
    name: team.name,
    ownerId: team.ownerId,
    createdAt: team.createdAt,
    members: team.members.map((member) => ({
      userId: member.userId,
      role: member.role,
      joinedAt: member.joinedAt,
      email: byId.get(member.userId)?.email ?? 'former member',
    })),
    invites: [...team.invites],
  };
}

// Team tasks also carry the creator's email so members know who added what.
function publicTodo(todo, userList) {
  if (!todo.teamId) return todo;
  const creator = userList.find((user) => user.id === todo.userId);
  return { ...todo, createdByEmail: creator ? creator.email : 'former member' };
}

function isTeamMember(team, userId) {
  return team.members.some((member) => member.userId === userId);
}

function canUseTodo(todo, userId, teamList) {
  if (!todo.teamId) return todo.userId === userId;
  const team = teamList.find((item) => item.id === todo.teamId);
  return Boolean(team && isTeamMember(team, userId));
}

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: Boolean(process.env.VERCEL),
  path: '/',
  maxAge: SESSION_TTL,
};

function readCookie(header, name) {
  if (!header) return '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return part.slice(index + 1).trim();
    }
  }
  return '';
}

async function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  await store.mutate(['sessions'], (docs) => {
    const active = docs.sessions.filter((session) => session.expiresAt > now);
    active.push({
      tokenHash: hashToken(token),
      userId,
      createdAt: now,
      expiresAt: now + SESSION_TTL,
    });
    docs.sessions = active;
  });
  res.cookie(SESSION_COOKIE, token, COOKIE_OPTIONS);
}

async function destroySession(req, res) {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  if (token) {
    const tokenHash = hashToken(token);
    await store.mutate(['sessions'], (docs) => {
      docs.sessions = docs.sessions.filter((session) => session.tokenHash !== tokenHash);
    });
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

async function requireAuth(req, res, next) {
  try {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (!token) return res.status(401).json({ error: 'Please sign in.' });

    const tokenHash = hashToken(token);
    const session = (await loadSessions()).find(
      (item) => item.tokenHash === tokenHash && item.expiresAt > Date.now(),
    );
    if (!session) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }

    const user = (await loadUsers()).find((item) => item.id === session.userId);
    if (!user) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      return res.status(401).json({ error: 'Please sign in.' });
    }

    req.user = publicUser(user);
    req.tokenHash = tokenHash;
    next();
  } catch (error) {
    next(error);
  }
}

/* ---------- Auth API ---------- */

app.post('/api/auth/register', async (req, res) => {
  const email = cleanEmail(req.body?.email);
  if (!email) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  const problem = passwordProblem(req.body?.password);
  if (problem) {
    return res.status(400).json({ error: problem });
  }

  const { salt, passwordHash } = await hashPassword(req.body.password);

  // The duplicate check and the insert share one transaction, so two requests
  // registering the same email cannot both succeed.
  const registration = await store.mutate(['users'], (docs) => {
    if (docs.users.some((user) => user.email === email)) return { conflict: true };
    const user = {
      id: crypto.randomUUID(),
      email,
      salt,
      passwordHash,
      createdAt: Date.now(),
    };
    docs.users.push(user);
    return { conflict: false, user, firstAccount: docs.users.length === 1 };
  });

  if (registration.conflict) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const { user } = registration;

  // Tasks created before accounts existed belong to the first account.
  if (registration.firstAccount) {
    await store.mutate(['todos'], (docs) => {
      for (const todo of docs.todos) {
        if (!todo.userId) todo.userId = user.id;
      }
    });
  }

  // Pending team invitations for this email are accepted automatically.
  await store.mutate(['teams'], (docs) => {
    for (const team of docs.teams) {
      if (!team.invites.includes(email)) continue;
      if (!team.members.some((member) => member.userId === user.id)) {
        team.members.push({ userId: user.id, role: 'member', joinedAt: Date.now() });
      }
      team.invites = team.invites.filter((invite) => invite !== email);
    }
  });

  await createSession(user.id, res);
  res.status(201).json({ user: publicUser(user) });
});

app.post('/api/auth/login', async (req, res) => {
  const email = cleanEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const invalid = () => res.status(401).json({ error: 'Incorrect email or password.' });

  if (!email || !password) return invalid();

  const user = (await loadUsers()).find((item) => item.email === email);
  if (!user) {
    await scrypt(password, DUMMY_SALT, 64);
    return invalid();
  }

  const ok = await passwordMatches(password, user);
  if (!ok) return invalid();

  await createSession(user.id, res);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', async (req, res) => {
  await destroySession(req, res);
  res.status(204).end();
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

/* ---------- Teams API (every route requires a signed-in user) ---------- */

app.use('/api/teams', requireAuth);

app.get('/api/teams', async (req, res) => {
  const [teamList, userList] = await Promise.all([loadTeams(), loadUsers()]);
  res.json(
    teamList
      .filter((team) => isTeamMember(team, req.user.id))
      .map((team) => publicTeam(team, userList)),
  );
});

app.post('/api/teams', async (req, res) => {
  const name = cleanTeamName(req.body?.name);
  if (!name) {
    return res.status(400).json({ error: `Team name must be 2–${TEAM_NAME_MAX} characters.` });
  }

  const now = Date.now();
  const team = {
    id: crypto.randomUUID(),
    name,
    ownerId: req.user.id,
    createdAt: now,
    members: [{ userId: req.user.id, role: 'owner', joinedAt: now }],
    invites: [],
  };
  await store.mutate(['teams'], (docs) => {
    docs.teams.unshift(team);
  });
  res.status(201).json(publicTeam(team, await loadUsers()));
});

// The host adds a member by email. Known emails join immediately; unknown
// emails become pending invites that are accepted when that person registers.
app.post('/api/teams/:id/members', async (req, res) => {
  const email = cleanEmail(req.body?.email);
  if (!email) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  const outcome = await store.mutate(['teams', 'users'], (docs) => {
    const team = docs.teams.find((item) => item.id === req.params.id);
    if (!team) return { status: 404, error: 'Team not found.' };
    if (team.ownerId !== req.user.id) {
      return { status: 403, error: 'Only the team host can add members.' };
    }

    const existing = docs.users.find((user) => user.email === email);
    if (existing && team.members.some((member) => member.userId === existing.id)) {
      return { status: 409, error: 'That person is already in the team.' };
    }
    if (team.invites.includes(email)) {
      return { status: 409, error: 'That email is already invited.' };
    }
    if (team.members.length + team.invites.length >= TEAM_MEMBER_MAX) {
      return {
        status: 400,
        error: `A team can have at most ${TEAM_MEMBER_MAX} people.`,
      };
    }

    if (existing) {
      team.members.push({ userId: existing.id, role: 'member', joinedAt: Date.now() });
    } else {
      team.invites.push(email);
    }

    return {
      status: existing ? 200 : 201,
      body: {
        status: existing ? 'added' : 'invited',
        team: publicTeam(team, docs.users),
      },
    };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.status(outcome.status).json(outcome.body);
});

app.delete('/api/teams/:id/members/:userId', async (req, res) => {
  const outcome = await store.mutate(['teams', 'users'], (docs) => {
    const team = docs.teams.find((item) => item.id === req.params.id);
    if (!team) return { status: 404, error: 'Team not found.' };
    if (team.ownerId !== req.user.id) {
      return { status: 403, error: 'Only the team host can remove members.' };
    }
    if (req.params.userId === team.ownerId) {
      return { status: 400, error: 'The host cannot be removed. Delete the team instead.' };
    }

    const index = team.members.findIndex((member) => member.userId === req.params.userId);
    if (index === -1) {
      return { status: 404, error: 'That person is not in the team.' };
    }
    team.members.splice(index, 1);
    return { status: 200, body: { team: publicTeam(team, docs.users) } };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.json(outcome.body);
});

app.delete('/api/teams/:id/invites/:email', async (req, res) => {
  const email = cleanEmail(req.params.email);

  const outcome = await store.mutate(['teams', 'users'], (docs) => {
    const team = docs.teams.find((item) => item.id === req.params.id);
    if (!team) return { status: 404, error: 'Team not found.' };
    if (team.ownerId !== req.user.id) {
      return { status: 403, error: 'Only the team host can cancel invitations.' };
    }

    const index = team.invites.indexOf(email);
    if (index === -1) return { status: 404, error: 'Invitation not found.' };
    team.invites.splice(index, 1);
    return { status: 200, body: { team: publicTeam(team, docs.users) } };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.json(outcome.body);
});

app.post('/api/teams/:id/leave', async (req, res) => {
  const outcome = await store.mutate(['teams'], (docs) => {
    const team = docs.teams.find((item) => item.id === req.params.id);
    if (!team) return { status: 404, error: 'Team not found.' };

    const index = team.members.findIndex((member) => member.userId === req.user.id);
    if (index === -1) return { status: 404, error: 'You are not in this team.' };
    if (team.ownerId === req.user.id) {
      return { status: 400, error: 'The host cannot leave. Delete the team instead.' };
    }

    team.members.splice(index, 1);
    return { status: 204 };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.status(204).end();
});

app.delete('/api/teams/:id', async (req, res) => {
  const outcome = await store.mutate(['teams', 'todos'], (docs) => {
    const index = docs.teams.findIndex((item) => item.id === req.params.id);
    if (index === -1) return { status: 404, error: 'Team not found.' };
    const team = docs.teams[index];
    if (team.ownerId !== req.user.id) {
      return { status: 403, error: 'Only the team host can delete the team.' };
    }

    docs.teams.splice(index, 1);
    docs.todos = docs.todos.filter((todo) => todo.teamId !== team.id);
    return { status: 204 };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.status(204).end();
});

/* ---------- ML prediction API (proxied to the FastAPI inference service) ---------- */

class MlError extends Error {
  constructor(message, { status = 0, code = 'ML_ERROR' } = {}) {
    super(message);
    this.name = 'MlError';
    this.status = status;
    this.code = code;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function mlRequest(pathname, { method = 'POST', body, timeoutMs = ML_TIMEOUT_MS } = {}) {
  if (!ML_API_BASE_URL) {
    throw new MlError('ML service is not configured.', { code: 'ML_NOT_CONFIGURED' });
  }

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (ML_API_KEY) headers['X-API-Key'] = ML_API_KEY;

      const response = await fetch(`${ML_API_BASE_URL}${pathname}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        const error = new MlError(
          `ML service returned ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
          { status: response.status, code: 'ML_UPSTREAM' },
        );
        // A sleeping Space answers with 5xx; one retry usually wakes it.
        if (response.status >= 500 && attempt === 0) {
          lastError = error;
          await sleep(ML_RETRY_DELAY_MS);
          continue;
        }
        throw error;
      }

      return await response.json();
    } catch (error) {
      clearTimeout(timer);
      if (error instanceof MlError) throw error;

      const timedOut = error?.name === 'AbortError';
      const retryable = timedOut || error instanceof TypeError;
      if (retryable && attempt === 0) {
        lastError = new MlError(
          timedOut ? 'ML service timed out.' : 'ML service is unreachable.',
          { code: timedOut ? 'ML_TIMEOUT' : 'ML_UNREACHABLE' },
        );
        await sleep(ML_RETRY_DELAY_MS);
        continue;
      }
      throw new MlError(
        timedOut ? 'ML service timed out.' : 'ML service is unreachable.',
        { code: timedOut ? 'ML_TIMEOUT' : 'ML_UNREACHABLE' },
      );
    }
  }

  throw lastError ?? new MlError('ML service is unavailable.', { code: 'ML_UNAVAILABLE' });
}

function sendMlError(res, error) {
  const known = error instanceof MlError;
  const code = known ? error.code : 'ML_ERROR';

  if (code === 'ML_INVALID') {
    return res.status(400).json({ error: error.message, code });
  }

  let status = 503;
  let message = 'The ML service is unavailable right now. No estimates were generated.';
  if (code === 'ML_NOT_CONFIGURED') {
    message = 'ML predictions are not configured on this server. Set ML_API_BASE_URL.';
  } else if (code === 'ML_TIMEOUT') {
    message = 'The ML service did not respond in time. It may be waking up; try again shortly.';
  } else if (code === 'ML_UNREACHABLE') {
    message = 'The ML service is unreachable. It may be starting up; try again shortly.';
  } else if (code === 'ML_UPSTREAM' && error.status === 401) {
    status = 502;
    message = 'The ML service rejected the API credentials.';
  } else if (code === 'ML_UPSTREAM' && error.status === 422) {
    status = 400;
    message = 'The ML service rejected the task details.';
  }

  console.error(`[api] ML request failed (${code}):`, error.message);
  res.status(status).json({ error: message, code });
}

function mlTaskPayload(todo) {
  return {
    task_name: todo.text,
    priority: todo.priority,
    category: todo.category || 'Software Engineering',
    created_date: new Date(todo.createdAt).toISOString().slice(0, 10),
    due_date: todo.dueDate || null,
    is_repeated: false,
    repeat_cadence: null,
  };
}

function mlDraftPayload(body) {
  const text = cleanText(body?.text ?? body?.task_name);
  if (!text) {
    throw new MlError('Task text is required for a prediction.', {
      status: 400,
      code: 'ML_INVALID',
    });
  }
  return {
    task_name: text,
    priority: cleanPriority(body?.priority),
    category: cleanCategory(body?.category) || 'Software Engineering',
    created_date: new Date().toISOString().slice(0, 10),
    due_date: cleanDueDate(body?.dueDate ?? body?.due_date) || null,
    is_repeated: Boolean(body?.isRepeated),
    repeat_cadence: null,
  };
}

app.use('/api/ml', requireAuth);

app.post('/api/ml/analyze', async (req, res) => {
  try {
    const payload = {
      ...mlDraftPayload(req.body),
      start_date: new Date().toISOString().slice(0, 10),
    };
    res.json(await mlRequest('/predict-task', { body: payload }));
  } catch (error) {
    sendMlError(res, error);
  }
});

app.post('/api/ml/delay', async (req, res) => {
  try {
    res.json(await mlRequest('/predict-delay', { body: mlDraftPayload(req.body) }));
  } catch (error) {
    sendMlError(res, error);
  }
});

app.post('/api/ml/duration', async (req, res) => {
  try {
    res.json(await mlRequest('/predict-duration', { body: mlDraftPayload(req.body) }));
  } catch (error) {
    sendMlError(res, error);
  }
});

app.post('/api/ml/deadline', async (req, res) => {
  try {
    const payload = {
      ...mlDraftPayload(req.body),
      start_date: new Date().toISOString().slice(0, 10),
    };
    res.json(await mlRequest('/recommend-deadline', { body: payload }));
  } catch (error) {
    sendMlError(res, error);
  }
});

// Batch risk scores for the unfinished tasks in the active scope.
app.post('/api/ml/existing-tasks', async (req, res) => {
  try {
    const teamId = typeof req.body?.teamId === 'string' ? req.body.teamId : '';
    const list = await loadTodos();
    let scoped;

    if (teamId) {
      const team = (await loadTeams()).find((item) => item.id === teamId);
      if (!team || !isTeamMember(team, req.user.id)) {
        return res.status(404).json({ error: 'Team not found.' });
      }
      scoped = list.filter((todo) => todo.teamId === teamId);
    } else {
      scoped = list.filter((todo) => !todo.teamId && todo.userId === req.user.id);
    }

    const pending = scoped.filter((todo) => !todo.done).slice(0, ML_BATCH_LIMIT);
    if (pending.length === 0) {
      return res.json({ predictions: [], model_version: null });
    }

    const result = await mlRequest('/predict-existing-tasks', {
      body: { tasks: pending.map((todo) => ({ id: todo.id, ...mlTaskPayload(todo) })) },
    });
    res.json(result);
  } catch (error) {
    sendMlError(res, error);
  }
});

app.get('/api/ml/health', async (_req, res) => {
  if (!ML_API_BASE_URL) {
    return res.status(503).json({
      status: 'not_configured',
      configured: false,
      error: 'ML predictions are not configured on this server. Set ML_API_BASE_URL.',
    });
  }
  try {
    const health = await mlRequest('/health', {
      method: 'GET',
      timeoutMs: Math.min(ML_TIMEOUT_MS, 15000),
    });
    res.json({ ...health, configured: true });
  } catch (error) {
    sendMlError(res, error);
  }
});

app.get('/api/ml/performance', async (_req, res) => {
  try {
    res.json(await mlRequest('/model-performance', { method: 'GET' }));
  } catch (error) {
    sendMlError(res, error);
  }
});

/* ---------- Todos API (every route requires a signed-in user) ---------- */

app.use('/api/todos', requireAuth);

app.get('/api/todos', async (req, res) => {
  const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : '';
  const list = await loadTodos();
  const userList = await loadUsers();

  if (teamId) {
    const team = (await loadTeams()).find((item) => item.id === teamId);
    if (!team || !isTeamMember(team, req.user.id)) {
      return res.status(404).json({ error: 'Team not found.' });
    }
    return res.json(
      list.filter((todo) => todo.teamId === teamId).map((todo) => publicTodo(todo, userList)),
    );
  }

  res.json(
    list
      .filter((todo) => !todo.teamId && todo.userId === req.user.id)
      .map((todo) => publicTodo(todo, userList)),
  );
});

app.post('/api/todos', async (req, res) => {
  const text = cleanText(req.body?.text);
  if (!text) {
    return res.status(400).json({ error: 'Task text is required.' });
  }

  const teamId = typeof req.body?.teamId === 'string' ? req.body.teamId : '';
  const outcome = await store.mutate(['todos', 'teams'], (docs) => {
    if (teamId) {
      const team = docs.teams.find((item) => item.id === teamId);
      if (!team || !isTeamMember(team, req.user.id)) {
        return { status: 404, error: 'Team not found.' };
      }
    }

    const todo = {
      id: crypto.randomUUID(),
      userId: req.user.id,
      teamId,
      text,
      done: false,
      priority: cleanPriority(req.body?.priority),
      category: cleanCategory(req.body?.category),
      dueDate: cleanDueDate(req.body?.dueDate),
      dueTime: cleanDueTime(req.body?.dueTime),
      createdAt: Date.now(),
      completedAt: null,
      subtasks: normalizeSubtasks(req.body?.subtasks),
      notes: normalizeNotes(req.body?.notes),
      progress: cleanProgress(req.body?.progress),
      starred: Boolean(req.body?.starred),
    };
    docs.todos.unshift(todo);
    return { status: 201, todo };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.status(201).json(publicTodo(outcome.todo, await loadUsers()));
});

app.delete('/api/todos/completed', async (req, res) => {
  const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : '';
  const outcome = await store.mutate(['todos', 'teams'], (docs) => {
    if (teamId) {
      const team = docs.teams.find((item) => item.id === teamId);
      if (!team || !isTeamMember(team, req.user.id)) {
        return { status: 404, error: 'Team not found.' };
      }
    }

    const before = docs.todos.length;
    docs.todos = docs.todos.filter((todo) => {
      if (!todo.done) return true;
      if (teamId) return todo.teamId !== teamId;
      return todo.teamId || todo.userId !== req.user.id;
    });
    return { status: 200, removed: before - docs.todos.length };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.json({ removed: outcome.removed });
});

app.patch('/api/todos/:id', async (req, res) => {
  const outcome = await store.mutate(['todos', 'teams'], (docs) => {
    const todo = docs.todos.find((item) => item.id === req.params.id);
    if (!todo || !canUseTodo(todo, req.user.id, docs.teams)) {
      return { status: 404, error: 'Task not found.' };
    }

    const body = req.body ?? {};
    if ('text' in body) {
      const text = cleanText(body.text);
      if (!text) return { status: 400, error: 'Task text cannot be empty.' };
      todo.text = text;
    }
    if ('done' in body) {
      todo.done = Boolean(body.done);
      todo.completedAt = todo.done ? Date.now() : null;
    }
    if ('priority' in body) todo.priority = cleanPriority(body.priority);
    if ('category' in body) todo.category = cleanCategory(body.category);
    if ('dueDate' in body) todo.dueDate = cleanDueDate(body.dueDate);
    if ('dueTime' in body) todo.dueTime = cleanDueTime(body.dueTime);
    // A time without a date is meaningless; drop it when the date is cleared.
    if (!todo.dueDate) todo.dueTime = '';
    if ('subtasks' in body) todo.subtasks = normalizeSubtasks(body.subtasks);
    if ('notes' in body) todo.notes = normalizeNotes(body.notes);
    if ('progress' in body) todo.progress = cleanProgress(body.progress);
    if ('starred' in body) todo.starred = Boolean(body.starred);

    return { status: 200, todo };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.json(publicTodo(outcome.todo, await loadUsers()));
});

app.delete('/api/todos/:id', async (req, res) => {
  const outcome = await store.mutate(['todos', 'teams'], (docs) => {
    const index = docs.todos.findIndex(
      (item) => item.id === req.params.id && canUseTodo(item, req.user.id, docs.teams),
    );
    if (index === -1) return { status: 404, error: 'Task not found.' };
    docs.todos.splice(index, 1);
    return { status: 204 };
  });

  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.status(204).end();
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', storage: store.kind, time: new Date().toISOString() });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

/* ---------- Production build ---------- */

app.use(express.static(DIST_DIR));
app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  res.sendFile(path.join(DIST_DIR, 'index.html'), (error) => {
    if (error) res.status(404).send('Not found. Run "npm run build" first.');
  });
});

app.use((error, _req, res, _next) => {
  const status = Number(error?.status || error?.statusCode) || 500;
  if (status >= 500) console.error('[api]', error);
  if (status === 400) {
    return res.status(400).json({ error: 'Invalid request body.' });
  }
  res.status(status).json({ error: status >= 500 ? 'Internal server error.' : error.message });
});

export { app };
export default app;

// On Vercel the platform imports `app` and invokes it as a function. Locally we
// warm the store and listen on a port as before.
if (!process.env.VERCEL) {
  await Promise.all([loadTodos(), loadUsers(), loadSessions(), loadTeams()]);
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`[api] To-Do API listening on http://127.0.0.1:${PORT} (storage: ${store.kind})`);
  });
}
