import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getRememberSession, setRememberSession, supabase } from '../lib/supabase';
import { saveProfile } from '../lib/db';

/*
 * Authentication with Supabase Auth (email + password).
 * `user` is null when signed out and undefined while the saved session is
 * being restored on page load (route guards show a loader meanwhile).
 */

const AuthContext = createContext(null);

export function nameFromEmail(email) {
  const local = email.split('@')[0] || '';
  const name = local
    .split(/[._\-\d]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
  return name || 'Student';
}

/** The shape the rest of the app uses: { id, name, email, college, remember }. */
function toAppUser(authUser) {
  if (!authUser) return null;
  const meta = authUser.user_metadata || {};
  const email = (authUser.email || '').toLowerCase();
  return {
    id: authUser.id,
    email,
    name: meta.name || nameFromEmail(email),
    college: meta.college || '',
    remember: getRememberSession(),
  };
}

/** Turns Supabase error messages into friendly text for the forms. */
function friendlyAuthError(error) {
  const message = error?.message || 'Something went wrong. Please try again.';
  if (/invalid login credentials/i.test(message)) return 'That email and password don’t match an account.';
  if (/email not confirmed/i.test(message)) return 'Please confirm your email first. Check your inbox for the confirmation link.';
  if (/already registered|already exists/i.test(message)) return 'An account with this email already exists. Log in instead.';
  if (/rate limit|too many/i.test(message)) return 'Too many attempts. Please wait a minute and try again.';
  if (/failed to fetch|network/i.test(message)) return 'Couldn’t reach Supabase. Check your internet connection and the URL in .env.';
  if (/invalid api key|apikey/i.test(message)) return 'Supabase rejected the API key. Check VITE_SUPABASE_ANON_KEY in .env.';
  return message;
}

const redirectTo = (path) => `${window.location.origin}${path}`;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setUser(toAppUser(data.session?.user));
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // Only replace the user object when identity/profile actually changes, so token refreshes don't re-render the app.
      setUser((current) => {
        const next = toAppUser(session?.user);
        if (current && next && current.id === next.id && current.name === next.name && current.college === next.college && current.email === next.email) {
          return current;
        }
        return next;
      });
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const login = useCallback(async ({ email, password, remember }) => {
    setRememberSession(remember);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) throw new Error(friendlyAuthError(error));
  }, []);

  /**
   * Creates an account. Returns { account, needsConfirmation }.
   * needsConfirmation is true when the Supabase project requires email
   * confirmation (the default): the user must click the link in their inbox.
   */
  const register = useCallback(async ({ name, email, password, college }) => {
    setRememberSession(false);
    const normalized = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signUp({
      email: normalized,
      password,
      options: {
        data: { name: name.trim(), college: college.trim() },
        emailRedirectTo: redirectTo('/app'),
      },
    });
    if (error) throw new Error(friendlyAuthError(error));
    // With confirmation on, an existing email comes back as a user with no identities.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('An account with this email already exists. Log in instead.');
    }
    return {
      account: { name: name.trim(), email: normalized, college: college.trim() },
      needsConfirmation: !data.session,
    };
  }, []);

  const sendPasswordReset = useCallback(async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: redirectTo('/reset-password'),
    });
    if (error) throw new Error(friendlyAuthError(error));
  }, []);

  const updatePassword = useCallback(async (password) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(friendlyAuthError(error));
    setRecovering(false);
  }, []);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null);
  }, []);

  const updateUser = useCallback(
    async (changes) => {
      if (!user) return;
      const name = changes.name ?? user.name;
      const college = changes.college ?? user.college;
      const { error } = await supabase.auth.updateUser({ data: { name, college } });
      if (error) throw new Error(friendlyAuthError(error));
      await saveProfile(user.id, { name, college });
      setUser((current) => (current ? { ...current, name, college } : current));
    },
    [user]
  );

  const value = useMemo(
    () => ({
      user,
      loading: user === undefined,
      recovering,
      login,
      register,
      logout,
      updateUser,
      sendPasswordReset,
      updatePassword,
    }),
    [user, recovering, login, register, logout, updateUser, sendPasswordReset, updatePassword]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
