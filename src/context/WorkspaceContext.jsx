import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { getDemoData } from '../data/mockData';
import { readJSON } from '../utils/storage';
import {
  clearWorkspaceData, countWorkspaceRecords, createSeedWorkspace, isDemoDataLoaded, mergeDemoData,
  normalizeWorkspace, summarizeDemoData,
} from '../utils/workspaceData';
import { daysUntil, startOfToday, toISODate } from '../utils/dateUtils';
import { getFileType, getInitials, shortName, uid } from '../utils/projectUtils';
import {
  hasChanges, loadWorkspace, pushWorkspaceChanges, removeResourceFiles, signResourceUrls, uploadResourceFile,
} from '../lib/db';
import { isMissingSchemaError } from '../lib/supabase';
import StatusScreen from '../components/common/StatusScreen';
import Button from '../components/common/Button';
import SchemaMissingScreen from '../components/common/SchemaMissingScreen';

/*
 * Holds all workspace data (projects, tasks, team, resources, activity) for
 * the signed-in user. Data is loaded from Supabase when the workspace opens,
 * and every change is saved back automatically (only the rows that changed).
 */

const WorkspaceContext = createContext(null);
const MAX_ACTIVITY = 30;
const SAVE_DELAY_MS = 400;
const RETRY_DELAY_MS = 5000;
const SIGNED_URL_REFRESH_MS = 50 * 60 * 1000;

const SAVE_ERROR = 'Couldn’t save to the database. Check your connection and try again. Nothing was changed.';

/** Adds an entry to the activity feed (newest first). */
function withActivity(state, entry) {
  const item = { id: uid('a'), actorId: 'me', at: Date.now(), project: '', ...entry };
  return { ...state, activity: [item, ...state.activity].slice(0, MAX_ACTIVITY) };
}

function deadlineText(days) {
  if (days < 0) return 'is overdue';
  if (days === 0) return 'is due today';
  if (days === 1) return 'is due tomorrow';
  return `is due in ${days} days`;
}

/**
 * Reads the workspace from Supabase. A brand-new account gets the sample data
 * (or, if this browser still has a workspace saved by the old offline version,
 * that workspace is imported once).
 */
async function openWorkspace(user) {
  const { initialized, workspace } = await loadWorkspace(user.id);
  if (initialized) {
    const data = normalizeWorkspace(workspace, user);
    return { data, remote: workspace };
  }
  const legacy = normalizeWorkspace(readJSON(`buildsphere:workspace:${user.email}`), user);
  const data = legacy ?? createSeedWorkspace(user, workspace.prefs);
  await pushWorkspaceChanges(user.id, workspace, data, { markInitialized: true });
  return { data, remote: data };
}

/** Loads the workspace, then hands it to the store. Shows loading and error screens meanwhile. */
export function WorkspaceProvider({ children }) {
  const { user, logout } = useAuth();
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const userRef = useRef(user);
  userRef.current = user;

  // Load once per account (and on "Try again"); profile edits don't reload the workspace.
  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    openWorkspace(userRef.current)
      .then((result) => active && setState({ status: 'ready', ...result }))
      .catch((error) => active && setState({ status: 'error', error }));
    return () => {
      active = false;
    };
  }, [user.id, attempt]);

  if (state.status === 'loading') return <StatusScreen loading title="Loading your workspace…" />;

  if (state.status === 'error') {
    if (isMissingSchemaError(state.error)) return <SchemaMissingScreen onRetry={() => setAttempt((n) => n + 1)} />;
    return (
      <StatusScreen
        tone="error"
        title="Couldn’t load your workspace"
        action={
          <>
            <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>{' '}
            <Button variant="secondary" onClick={logout}>Log out</Button>
          </>
        }
      >
        <p>{state.error?.message || 'Supabase didn’t respond.'}</p>
      </StatusScreen>
    );
  }

  return (
    <WorkspaceStore initialData={state.data} initialRemote={state.remote}>
      {children}
    </WorkspaceStore>
  );
}

function WorkspaceStore({ initialData, initialRemote, children }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [data, setData] = useState(initialData);
  const dataRef = useRef(data);
  dataRef.current = data;

  /* ---------- Saving to Supabase ---------- */

  // What the database holds right now. Only moves forward after a successful save.
  const remoteRef = useRef(initialRemote);
  // Saves run one at a time, in order.
  const queueRef = useRef(Promise.resolve());
  const [saveStatus, setSaveStatus] = useState('saved'); // saved | saving | error
  const errorShownRef = useRef(false);

  const runExclusive = useCallback((task) => {
    const run = queueRef.current.then(task, task);
    queueRef.current = run.catch(() => {});
    return run;
  }, []);

  /** Writes whatever changed since the last successful save. */
  const syncNow = useCallback(
    () =>
      runExclusive(async () => {
        const snapshot = dataRef.current;
        if (!hasChanges(remoteRef.current, snapshot)) return;
        setSaveStatus('saving');
        await pushWorkspaceChanges(user.id, remoteRef.current, snapshot);
        remoteRef.current = snapshot;
        setSaveStatus(hasChanges(snapshot, dataRef.current) ? 'saving' : 'saved');
        errorShownRef.current = false;
      }),
    [runExclusive, user.id]
  );

  // Save every change shortly after it happens (quick edits are batched together). Failed saves retry.
  useEffect(() => {
    if (!hasChanges(remoteRef.current, data)) return undefined;
    let retry;
    const timer = setTimeout(function attempt() {
      syncNow().catch((error) => {
        console.error('[BuildSphere] Save failed', error);
        setSaveStatus('error');
        if (!errorShownRef.current) {
          errorShownRef.current = true;
          showToast('Couldn’t save your latest change to the database. Retrying…', 'error');
        }
        retry = setTimeout(attempt, RETRY_DELAY_MS);
      });
    }, SAVE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [data, syncNow, showToast]);

  // Warn before closing the tab while a change is still being saved.
  useEffect(() => {
    const onBeforeUnload = (event) => {
      if (!hasChanges(remoteRef.current, dataRef.current)) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  /**
   * Whole-workspace changes: save to the database first, then update the UI.
   * If saving fails, nothing changes and the error is thrown to the dialog.
   */
  const commit = useCallback(
    (makeNext) =>
      runExclusive(async () => {
        const next = makeNext(dataRef.current);
        try {
          await pushWorkspaceChanges(user.id, remoteRef.current, next);
        } catch (error) {
          console.error('[BuildSphere] Save failed', error);
          throw new Error(SAVE_ERROR);
        }
        remoteRef.current = next;
        dataRef.current = next; // guards against a second call before React re-renders
        setData(next);
        setSaveStatus('saved');
        return next;
      }),
    [runExclusive, user.id]
  );

  /* ---------- File links (Resources) ---------- */

  // Local object URLs for files uploaded in this tab (instant open), plus signed links for stored files.
  const [localUrls, setLocalUrls] = useState({});
  const localUrlsRef = useRef(localUrls);
  localUrlsRef.current = localUrls;
  const [signedUrls, setSignedUrls] = useState({});
  const [signedAt, setSignedAt] = useState(0);

  useEffect(() => {
    const missing = data.resources.filter((r) => r.storagePath && !signedUrls[r.id] && !localUrls[r.id]);
    if (missing.length === 0) return undefined;
    let active = true;
    signResourceUrls(missing.map((r) => r.storagePath))
      .then((byPath) => {
        if (!active) return;
        const byId = {};
        missing.forEach((r) => {
          if (byPath[r.storagePath]) byId[r.id] = byPath[r.storagePath];
        });
        setSignedUrls((current) => ({ ...current, ...byId }));
      })
      .catch((error) => console.error('[BuildSphere] Couldn’t create file links', error));
    return () => {
      active = false;
    };
  }, [data.resources, signedUrls, localUrls, signedAt]);

  // Signed links expire after an hour, so refresh them regularly.
  useEffect(() => {
    const timer = setInterval(() => {
      setSignedUrls({});
      setSignedAt(Date.now());
    }, SIGNED_URL_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const fileUrls = useMemo(() => ({ ...signedUrls, ...localUrls }), [signedUrls, localUrls]);

  const revokeFileUrls = useCallback(() => {
    Object.values(localUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
    setLocalUrls({});
    setSignedUrls({});
  }, []);

  useEffect(() => () => Object.values(localUrlsRef.current).forEach((url) => URL.revokeObjectURL(url)), []);

  /** Deletes stored files in the background; a failure only leaves an orphaned file behind. */
  const removeStoredFiles = useCallback((resources) => {
    const paths = resources.map((r) => r.storagePath).filter(Boolean);
    if (paths.length === 0) return;
    removeResourceFiles(paths).catch((error) => console.error('[BuildSphere] Couldn’t delete stored files', error));
  }, []);

  const projectName = useCallback(
    (state, projectId) => shortName(state.projects.find((p) => p.id === projectId)?.name || ''),
    []
  );

  /* ---------- Projects ---------- */

  const addProject = useCallback((input) => {
    const project = { ...input, id: uid('project'), createdAt: Date.now() };
    setData((state) =>
      withActivity({ ...state, projects: [project, ...state.projects] }, { action: 'created the project', target: shortName(project.name) })
    );
    return project;
  }, []);

  const updateProject = useCallback((id, changes) => {
    setData((state) => {
      const before = state.projects.find((p) => p.id === id);
      if (!before) return state;
      let action = 'updated the project';
      if (changes.dueDate && changes.dueDate !== before.dueDate) action = 'updated the deadline for';
      else if (changes.status && changes.status !== before.status) action = 'changed the status of';
      const projects = state.projects.map((p) => (p.id === id ? { ...p, ...changes } : p));
      return withActivity({ ...state, projects }, { action, target: shortName(changes.name || before.name) });
    });
  }, []);

  const deleteProject = useCallback((id) => {
    setData((state) => {
      const project = state.projects.find((p) => p.id === id);
      return withActivity(
        {
          ...state,
          projects: state.projects.filter((p) => p.id !== id),
          tasks: state.tasks.filter((t) => t.projectId !== id),
          resources: state.resources.map((r) => (r.projectId === id ? { ...r, projectId: null } : r)),
        },
        { action: 'deleted the project', target: shortName(project?.name || 'Untitled') }
      );
    });
  }, []);

  /* ---------- Tasks ---------- */

  const addTask = useCallback(
    (input) => {
      const task = { ...input, id: uid('task'), createdAt: Date.now() };
      setData((state) =>
        withActivity(
          { ...state, tasks: [task, ...state.tasks] },
          { action: 'added a new task', target: task.title, project: projectName(state, task.projectId) }
        )
      );
      return task;
    },
    [projectName]
  );

  const updateTask = useCallback(
    (id, changes) => {
      setData((state) => {
        const before = state.tasks.find((t) => t.id === id);
        if (!before) return state;
        const after = { ...before, ...changes };
        let action = 'updated the task';
        if (after.status !== before.status) {
          action = after.status === 'completed' ? 'marked complete' : `moved to ${after.status === 'todo' ? 'To Do' : 'In Progress'}`;
        } else if (after.dueDate !== before.dueDate) action = 'updated the deadline for';
        return withActivity(
          { ...state, tasks: state.tasks.map((t) => (t.id === id ? after : t)) },
          { action, target: after.title, project: projectName(state, after.projectId) }
        );
      });
    },
    [projectName]
  );

  /** Checkbox behaviour: done ↔ to do. */
  const toggleTask = useCallback(
    (id) => {
      setData((state) => {
        const task = state.tasks.find((t) => t.id === id);
        if (!task) return state;
        const status = task.status === 'completed' ? 'todo' : 'completed';
        return withActivity(
          { ...state, tasks: state.tasks.map((t) => (t.id === id ? { ...t, status } : t)) },
          { action: status === 'completed' ? 'marked complete' : 'reopened', target: task.title, project: projectName(state, task.projectId) }
        );
      });
    },
    [projectName]
  );

  const deleteTask = useCallback(
    (id) => {
      setData((state) => {
        const task = state.tasks.find((t) => t.id === id);
        return withActivity(
          { ...state, tasks: state.tasks.filter((t) => t.id !== id) },
          { action: 'deleted the task', target: task?.title || 'Untitled', project: projectName(state, task?.projectId) }
        );
      });
    },
    [projectName]
  );

  /* ---------- Team ---------- */

  const addMember = useCallback(({ name, email, role, projectId }) => {
    const member = { id: uid('member'), name: name.trim(), email: email.trim().toLowerCase(), role, initials: getInitials(name) };
    setData((state) => {
      const projects = projectId
        ? state.projects.map((p) => (p.id === projectId ? { ...p, teamMembers: [...p.teamMembers, member.id] } : p))
        : state.projects;
      return withActivity(
        { ...state, members: [...state.members, member], projects },
        { action: 'added a teammate', target: member.name, project: projectId ? projectName(state, projectId) : '' }
      );
    });
    return member;
  }, [projectName]);

  const updateMember = useCallback((id, changes) => {
    setData((state) => ({
      ...state,
      members: state.members.map((m) =>
        m.id === id ? { ...m, ...changes, initials: getInitials(changes.name ?? m.name) } : m
      ),
    }));
  }, []);

  const removeMember = useCallback((id) => {
    setData((state) => {
      const member = state.members.find((m) => m.id === id);
      return withActivity(
        {
          ...state,
          members: state.members.filter((m) => m.id !== id),
          projects: state.projects.map((p) => ({ ...p, teamMembers: p.teamMembers.filter((mid) => mid !== id) })),
          tasks: state.tasks.map((t) => (t.assignedTo === id ? { ...t, assignedTo: '' } : t)),
        },
        { action: 'removed a teammate', target: member?.name || '' }
      );
    });
  }, []);

  /* ---------- Resources ---------- */

  /**
   * Uploads files to Supabase Storage and adds them to the resource list.
   * Returns { added, failed } so the page can report partial failures.
   */
  const addResources = useCallback(async (files, projectId) => {
    const today = toISODate(startOfToday());
    const items = [];
    const urls = {};
    const failed = [];
    for (const file of files) {
      const id = uid('res');
      try {
        const storagePath = await uploadResourceFile(user.id, id, file);
        urls[id] = URL.createObjectURL(file);
        items.push({ id, title: file.name, type: getFileType(file.name), projectId: projectId || null, uploadedAt: today, size: file.size, storagePath });
      } catch (error) {
        console.error('[BuildSphere] Upload failed', file.name, error);
        failed.push({ name: file.name, message: error?.message || 'Upload failed' });
      }
    }
    if (items.length > 0) {
      setLocalUrls((current) => ({ ...current, ...urls }));
      setData((state) =>
        withActivity(
          { ...state, resources: [...items, ...state.resources] },
          {
            action: 'added',
            target: items.length === 1 ? items[0].title : `${items.length} files`,
            project: projectId ? shortName(state.projects.find((p) => p.id === projectId)?.name || '') : '',
          }
        )
      );
    }
    return { added: items.length, failed };
  }, [user.id]);

  const deleteResource = useCallback((id) => {
    const resource = dataRef.current.resources.find((r) => r.id === id);
    setLocalUrls((urls) => {
      if (urls[id]) URL.revokeObjectURL(urls[id]);
      const { [id]: _removed, ...rest } = urls;
      return rest;
    });
    setData((state) => ({ ...state, resources: state.resources.filter((r) => r.id !== id) }));
    if (resource) removeStoredFiles([resource]);
  }, [removeStoredFiles]);

  /* ---------- Preferences & notifications ---------- */

  const updatePrefs = useCallback((changes) => {
    setData((state) => ({ ...state, prefs: { ...state.prefs, ...changes } }));
  }, []);

  const markNotificationsRead = useCallback((ids) => {
    setData((state) => ({
      ...state,
      readNotificationIds: Array.from(new Set([...state.readNotificationIds, ...ids])).slice(-200),
    }));
  }, []);

  /* ---------- Whole-workspace actions ---------- */

  /**
   * Adds the demo records alongside whatever is already there.
   * Does nothing if demo data is already present, so it can't create duplicates.
   */
  const loadDemoData = useCallback(async () => {
    if (isDemoDataLoaded(dataRef.current)) return { status: 'already-loaded' };
    const demo = getDemoData(user);
    await commit((current) => (isDemoDataLoaded(current) ? current : mergeDemoData(current, demo)));
    return { status: 'loaded', added: summarizeDemoData(demo) };
  }, [commit, user]);

  /** Clears projects, tasks, teammates, resources, activity and notifications. Keeps the user, session and preferences. */
  const deleteAllWorkspaceData = useCallback(async () => {
    const before = dataRef.current.resources;
    await commit((current) => clearWorkspaceData(current));
    removeStoredFiles(before);
    revokeFileUrls();
  }, [commit, removeStoredFiles, revokeFileUrls]);

  /** Settings → Reset: replace everything with a fresh copy of the demo data (preferences kept). */
  const resetWorkspace = useCallback(async () => {
    const before = dataRef.current.resources;
    await commit((current) => createSeedWorkspace(user, current.prefs));
    removeStoredFiles(before);
    revokeFileUrls();
  }, [commit, removeStoredFiles, revokeFileUrls, user]);

  const recordCounts = useMemo(() => countWorkspaceRecords(data), [data]);
  const demoLoaded = useMemo(() => isDemoDataLoaded(data), [data]);

  // Deadline reminders are generated from task data, so they always match the dashboard.
  const notifications = useMemo(() => {
    const { prefs, tasks, projects, storedNotifications, readNotificationIds } = data;
    const list = [];
    if (prefs.deadlineReminders) {
      tasks
        .filter((t) => t.status !== 'completed' && daysUntil(t.dueDate) !== null && daysUntil(t.dueDate) <= 2)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .forEach((t) => {
          const days = daysUntil(t.dueDate);
          if (days < -14) return;
          list.push({
            id: `due:${t.id}:${t.dueDate}`,
            type: 'deadline',
            title: `${t.title} ${deadlineText(days)}`,
            body: shortName(projects.find((p) => p.id === t.projectId)?.name || ''),
            urgent: days <= 0,
          });
        });
    }
    storedNotifications.forEach((n) => {
      if (n.type === 'task' && !prefs.taskUpdates) return;
      if (n.type === 'team' && !prefs.teamActivity) return;
      list.push(n);
    });
    return list.map((n) => ({ ...n, read: readNotificationIds.includes(n.id) }));
  }, [data]);

  const value = useMemo(
    () => ({
      ...data,
      fileUrls,
      saveStatus,
      flushSaves: syncNow,
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
      recordCounts,
      demoLoaded,
      getProject: (id) => data.projects.find((p) => p.id === id),
      getMember: (id) => data.members.find((m) => m.id === id),
      addProject,
      updateProject,
      deleteProject,
      addTask,
      updateTask,
      toggleTask,
      deleteTask,
      addMember,
      updateMember,
      removeMember,
      addResources,
      deleteResource,
      updatePrefs,
      markNotificationsRead,
      resetWorkspace,
      loadDemoData,
      deleteAllWorkspaceData,
    }),
    [
      data, fileUrls, saveStatus, syncNow, notifications, addProject, updateProject, deleteProject, addTask, updateTask, toggleTask,
      deleteTask, addMember, updateMember, removeMember, addResources, deleteResource, updatePrefs,
      markNotificationsRead, resetWorkspace, loadDemoData, deleteAllWorkspaceData, recordCounts, demoLoaded,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('useWorkspace must be used inside <WorkspaceProvider>');
  return context;
}
