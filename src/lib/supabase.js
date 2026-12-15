import { createClient } from '@supabase/supabase-js';

/*
 * Single Supabase client for the whole app.
 * Keys come from .env (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY).
 */

const url = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const looksLikePlaceholder = (value) => !value || /your[-_ ]|paste|xxxx/i.test(value);

/** False until real keys are pasted into .env (the app then shows a setup screen instead of crashing). */
export const isSupabaseConfigured = !looksLikePlaceholder(url) && !looksLikePlaceholder(key) && /^https?:\/\//.test(url);

/** Storage bucket that holds files uploaded on the Resources page. */
export const RESOURCES_BUCKET = 'resources';

const REMEMBER_KEY = 'buildsphere:remember';

/** "Remember me": true keeps the session in localStorage, false in sessionStorage (ends with the tab). */
export function setRememberSession(remember) {
  try {
    window.localStorage.setItem(REMEMBER_KEY, remember ? 'true' : 'false');
  } catch {
    // Storage blocked: Supabase falls back to its in-memory session.
  }
}

export function getRememberSession() {
  try {
    return window.localStorage.getItem(REMEMBER_KEY) !== 'false';
  } catch {
    return true;
  }
}

/** Session storage adapter that honours "Remember me". */
const sessionStore = {
  getItem(name) {
    try {
      return window.localStorage.getItem(name) ?? window.sessionStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem(name, value) {
    try {
      const remember = getRememberSession();
      (remember ? window.localStorage : window.sessionStorage).setItem(name, value);
      (remember ? window.sessionStorage : window.localStorage).removeItem(name);
    } catch {
      // Ignore: the session still lives in memory for this tab.
    }
  },
  removeItem(name) {
    try {
      window.localStorage.removeItem(name);
      window.sessionStorage.removeItem(name);
    } catch {
      // Nothing to clean up.
    }
  },
};

export const supabase = isSupabaseConfigured
  ? createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: sessionStore,
        storageKey: 'buildsphere-auth',
      },
    })
  : null;

/** True when an error means the database tables haven't been created yet. */
export function isMissingSchemaError(error) {
  if (!error) return false;
  const text = `${error.code || ''} ${error.message || ''}`;
  return /42P01|PGRST205|PGRST202|schema cache|does not exist/i.test(text);
}
