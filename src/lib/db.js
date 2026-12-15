import { RESOURCES_BUCKET, supabase } from './supabase';
import { DATA_VERSION, DEFAULT_PREFS } from '../data/mockData';

/*
 * Supabase data layer.
 *
 * The UI keeps working with one in-memory workspace object (projects, tasks,
 * members, resources, activity, storedNotifications, prefs…). This file maps
 * that object to real database tables and back:
 *
 *   loadWorkspace(userId)            → reads every table for the signed-in user
 *   pushWorkspaceChanges(uid, a, b)  → diffs two workspace snapshots and writes
 *                                      only the rows that were added, changed
 *                                      or removed
 *
 * Every table has Row Level Security, so a user can only ever read or write
 * their own rows (see supabase/schema.sql).
 */

/* ---------- value converters ---------- */

const dateToDb = (value) => (value ? value : null);
const dateFromDb = (value) => value ?? '';
const tsToDb = (value) => new Date(typeof value === 'number' ? value : value ? Date.parse(value) : Date.now()).toISOString();
const tsFromDb = (value) => (value ? Date.parse(value) : Date.now());
const same = (value) => value;
const listToDb = (value) => (Array.isArray(value) ? value : []);
const listFromDb = (value) => (Array.isArray(value) ? value : []);
const boolToDb = (value) => value === true;

/**
 * [app field, db column, toDb, fromDb]. Fields the app adds later that aren't
 * listed here are kept in the "extra" jsonb column, so nothing is ever lost.
 */
const TABLES = {
  projects: {
    table: 'projects',
    order: { column: 'created_at', ascending: false },
    fields: [
      ['name', 'name', same, same],
      ['description', 'description', same, same],
      ['category', 'category', same, same],
      ['tags', 'tags', listToDb, listFromDb],
      ['startDate', 'start_date', dateToDb, dateFromDb],
      ['dueDate', 'due_date', dateToDb, dateFromDb],
      ['status', 'status', same, same],
      ['teamMembers', 'team_members', listToDb, listFromDb],
      ['demo', 'demo', boolToDb, same],
      ['createdAt', 'created_at', tsToDb, tsFromDb],
    ],
  },
  tasks: {
    table: 'tasks',
    order: { column: 'created_at', ascending: false },
    fields: [
      ['title', 'title', same, same],
      ['description', 'description', same, same],
      ['projectId', 'project_id', same, same],
      ['assignedTo', 'assigned_to', same, same],
      ['priority', 'priority', same, same],
      ['status', 'status', same, same],
      ['dueDate', 'due_date', dateToDb, dateFromDb],
      ['demo', 'demo', boolToDb, same],
      ['createdAt', 'created_at', tsToDb, tsFromDb],
    ],
  },
  members: {
    table: 'members',
    order: { column: 'inserted_at', ascending: true },
    fields: [
      ['name', 'name', same, same],
      ['email', 'email', same, same],
      ['role', 'role', same, same],
      ['initials', 'initials', same, same],
      ['demo', 'demo', boolToDb, same],
    ],
  },
  resources: {
    table: 'resources',
    order: { column: 'inserted_at', ascending: false },
    fields: [
      ['title', 'title', same, same],
      ['type', 'type', same, same],
      ['projectId', 'project_id', same, same],
      ['uploadedAt', 'uploaded_at', dateToDb, dateFromDb],
      ['size', 'size', (v) => (Number.isFinite(v) ? Math.round(v) : 0), (v) => Number(v) || 0],
      ['storagePath', 'storage_path', (v) => v || null, same],
      ['demo', 'demo', boolToDb, same],
    ],
  },
  activity: {
    table: 'activity',
    order: { column: 'at', ascending: false },
    fields: [
      ['actorId', 'actor_id', same, same],
      ['action', 'action', same, same],
      ['target', 'target', same, same],
      ['project', 'project', same, same],
      ['at', 'at', tsToDb, tsFromDb],
      ['demo', 'demo', boolToDb, same],
    ],
  },
  storedNotifications: {
    table: 'notifications',
    order: { column: 'at', ascending: false },
    fields: [
      ['type', 'type', same, same],
      ['title', 'title', same, same],
      ['body', 'body', same, same],
      ['urgent', 'urgent', boolToDb, same],
      ['at', 'at', tsToDb, tsFromDb],
      ['demo', 'demo', boolToDb, same],
    ],
  },
};

export const LIST_KEYS = Object.keys(TABLES);

function toRow(spec, item, userId) {
  const row = { user_id: userId, id: item.id };
  const known = new Set(['id']);
  spec.fields.forEach(([field, column, toDb]) => {
    known.add(field);
    row[column] = toDb(item[field]);
  });
  const extra = {};
  Object.keys(item).forEach((field) => {
    if (!known.has(field) && item[field] !== undefined) extra[field] = item[field];
  });
  row.extra = extra;
  return row;
}

function fromRow(spec, row) {
  const item = { ...(row.extra && typeof row.extra === 'object' ? row.extra : {}), id: row.id };
  spec.fields.forEach(([field, column, , fromDb]) => {
    const value = fromDb(row[column]);
    // Keep records lean: optional flags that are false/empty are left off, like the original data.
    if ((field === 'demo' || field === 'urgent') && !value) return;
    if (field === 'storagePath' && !value) return;
    item[field] = value;
  });
  return item;
}

function check(result) {
  if (result.error) throw result.error;
  return result.data;
}

/* ---------- loading ---------- */

/**
 * Reads the whole workspace for a user.
 * Returns { initialized, workspace } — initialized is false for a brand-new account.
 */
export async function loadWorkspace(userId) {
  const profileResult = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  const profile = check(profileResult);

  const lists = await Promise.all(
    LIST_KEYS.map(async (key) => {
      const spec = TABLES[key];
      const rows = check(
        await supabase
          .from(spec.table)
          .select('*')
          .eq('user_id', userId)
          .order(spec.order.column, { ascending: spec.order.ascending })
          .order('id', { ascending: true })
      );
      return [key, rows.map((row) => fromRow(spec, row))];
    })
  );

  const workspace = {
    version: DATA_VERSION,
    ...Object.fromEntries(lists),
    readNotificationIds: Array.isArray(profile?.read_notification_ids) ? profile.read_notification_ids : [],
    prefs: { ...DEFAULT_PREFS, ...(profile?.prefs && typeof profile.prefs === 'object' ? profile.prefs : {}) },
  };

  // The signed-in user ("me") always comes first in the team list.
  workspace.members.sort((a, b) => (a.id === 'me' ? -1 : b.id === 'me' ? 1 : 0));

  return { initialized: profile?.workspace_initialized === true, workspace };
}

/* ---------- saving ---------- */

/** Rows that were added/changed and ids that were removed between two lists. */
function diffList(before = [], after = []) {
  const beforeById = new Map(before.map((item) => [item.id, item]));
  const afterIds = new Set();
  const upserts = [];
  after.forEach((item) => {
    afterIds.add(item.id);
    const old = beforeById.get(item.id);
    if (!old || (old !== item && JSON.stringify(old) !== JSON.stringify(item))) upserts.push(item);
  });
  const deletes = before.filter((item) => !afterIds.has(item.id)).map((item) => item.id);
  return { upserts, deletes };
}

const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** True when the two snapshots would write anything to the database. */
export function hasChanges(before, after) {
  if (!before) return true;
  if (!sameJSON(before.prefs, after.prefs) || !sameJSON(before.readNotificationIds, after.readNotificationIds)) return true;
  return LIST_KEYS.some((key) => {
    const { upserts, deletes } = diffList(before[key], after[key]);
    return upserts.length > 0 || deletes.length > 0;
  });
}

const CHUNK = 500;
const chunks = (list) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, i * CHUNK + CHUNK));

/**
 * Writes the difference between two workspace snapshots to Supabase.
 * `before` = what the database currently holds (null for a first save).
 */
export async function pushWorkspaceChanges(userId, before, after, { markInitialized = false } = {}) {
  const base = before || { prefs: null, readNotificationIds: null };

  for (const key of LIST_KEYS) {
    const spec = TABLES[key];
    const { upserts, deletes } = diffList(base[key], after[key]);
    for (const ids of chunks(deletes)) {
      check(await supabase.from(spec.table).delete().eq('user_id', userId).in('id', ids));
    }
    for (const items of chunks(upserts)) {
      const rows = items.map((item) => toRow(spec, item, userId));
      check(await supabase.from(spec.table).upsert(rows, { onConflict: 'user_id,id' }));
    }
  }

  const profileChanged =
    markInitialized || !sameJSON(base.prefs, after.prefs) || !sameJSON(base.readNotificationIds, after.readNotificationIds);
  if (profileChanged) {
    const changes = {
      id: userId,
      prefs: after.prefs,
      read_notification_ids: after.readNotificationIds,
      updated_at: new Date().toISOString(),
    };
    if (markInitialized) changes.workspace_initialized = true;
    check(await supabase.from('profiles').upsert(changes, { onConflict: 'id' }));
  }
}

/* ---------- profile ---------- */

export async function saveProfile(userId, { name, college, email }) {
  const changes = { id: userId, name, college, updated_at: new Date().toISOString() };
  if (email) changes.email = email;
  check(await supabase.from('profiles').upsert(changes, { onConflict: 'id' }));
}

/* ---------- file storage (Resources page) ---------- */

const safeFileName = (name) => name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120) || 'file';

/** Uploads a file to the private "resources" bucket. Returns its storage path. */
export async function uploadResourceFile(userId, resourceId, file) {
  const path = `${userId}/${resourceId}/${safeFileName(file.name)}`;
  check(
    await supabase.storage.from(RESOURCES_BUCKET).upload(path, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type || 'application/octet-stream',
    })
  );
  return path;
}

export async function removeResourceFiles(paths) {
  const list = paths.filter(Boolean);
  if (list.length === 0) return;
  for (const part of chunks(list)) {
    check(await supabase.storage.from(RESOURCES_BUCKET).remove(part));
  }
}

/** Short-lived links for private files: { [path]: url }. */
export async function signResourceUrls(paths, expiresIn = 60 * 60) {
  const list = paths.filter(Boolean);
  if (list.length === 0) return {};
  const data = check(await supabase.storage.from(RESOURCES_BUCKET).createSignedUrls(list, expiresIn));
  const urls = {};
  data.forEach((entry) => {
    if (entry.signedUrl && !entry.error) urls[entry.path] = entry.signedUrl;
  });
  return urls;
}
