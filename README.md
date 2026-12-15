# BuildSphere — Student Project Workspace

A React app where student teams organize projects, tasks, teammates, resources and deadlines, backed by **Supabase** (Auth, Postgres database and Storage).

## Quick start

Requires Node.js 18 or newer and a free Supabase project (supabase.com → New project).

1. **Paste your keys into `.env`** (the file explains where each one is in the dashboard):
   - `VITE_SUPABASE_URL`: Project Settings → API → Project URL
   - `VITE_SUPABASE_ANON_KEY`: Project Settings → API → `anon` `public` key (or the publishable key)
   - `SUPABASE_DB_URL`: **Connect** button → **Session pooler** URI, with your database password filled in
2. Run:

```bash
npm install
npm run dev        # http://localhost:3000
```

The first `npm run dev` creates all tables, security policies and the file-storage bucket in your Supabase project (from `supabase/schema.sql`). After that it just checks the database is ready and starts the app.

**Prefer not to paste the database password?** Leave `SUPABASE_DB_URL` empty and run `supabase/schema.sql` once in Supabase → SQL Editor → New query → Run. The app shows these steps itself if the tables are missing.

### Notes

- **Email confirmation** is on by default in Supabase: after signing up, click the link in the email, and you land in your workspace. To skip it while developing, turn off Authentication → Sign In / Providers → Email → *Confirm email*.
- The app runs on **port 3000** because that is Supabase's default *Site URL*, so confirmation and password-reset links work without changing any dashboard setting. If you deploy, set Authentication → URL Configuration → Site URL to your live address.
- Supabase's built-in email service only sends a few emails per hour. For real use, add your own SMTP server under Authentication → Emails.
- `npm run db:setup` re-runs the full schema at any time (safe to repeat).

## How the data is stored

| Table | What it holds |
| --- | --- |
| `profiles` | One row per account: name, college, preferences, read notifications |
| `projects`, `tasks`, `members`, `resources`, `activity`, `notifications` | Workspace records, one row each, keyed by `(user_id, id)` |
| Storage bucket `resources` | Uploaded files, private, stored under `<user id>/…`, 25 MB max per file |

Every table has **row-level security**: a signed-in user can only read and write their own rows and files. A trigger creates the `profiles` row when someone signs up.

The UI still works on one in-memory workspace object (`WorkspaceContext`). `src/lib/db.js` loads it from the tables when you open the app, and after each change it writes **only the rows that changed** (batched, retried on failure; whole-workspace actions like Delete All Data save first and only then update the screen). A brand-new account starts with the sample data; if the browser still has a workspace from the old offline version, that is imported instead.

## Demo data management

Both options are in the profile menu (avatar, top right).

- **Load Demo Data** adds 4 projects, 15 tasks, 4 teammates, 5 resource entries (file details only), 6 activity records and 3 notifications, dated relative to today. Your own records are never changed; if sample data is already present nothing is added.
- **Delete All Data** (type `DELETE` to confirm) deletes your projects, tasks, teammates (except you), resources and their stored files, activity and notifications from the database. Your account, profile and preferences stay. The empty workspace stays empty after a refresh.
- **Settings → Reset workspace** replaces everything with a fresh copy of the sample data.

## Features

| Area | What works |
| --- | --- |
| Landing | Sticky nav with smooth scrolling, interactive hero preview (tick tasks to update progress), features, how-it-works, product mockup, CTA, footer, mobile menu |
| Auth | Supabase Auth: sign up (with email confirmation), log in, remember me, forgot/reset password by email, protected routes with return-to-page |
| Dashboard | Greeting, live statistics, project cards, task panel with tabs/priority filter/sorting, upcoming deadlines, recent activity |
| Projects | Create, edit, delete (with confirmation), details modal with team and tasks, status filters, sorting |
| Tasks | Create, edit, delete, complete; status tabs, priority and project filters, "assigned to me" |
| Team | Member cards with projects, task counts and progress; add and remove members |
| Resources | Drag-and-drop or browse, uploads to private Supabase Storage, open/download from any device, project filter |
| Calendar | Month grid, previous/next/today, click any deadline for details |
| Settings | Profile, light/dark/system theme, notification preferences (control the bell menu), reset |
| Shell | Collapsible sidebar, mobile drawer, global search with quick results, notifications panel, profile menu, toasts |

Accessibility: semantic landmarks, labelled inputs, accessible names on icon buttons, focus-trapped dialogs that close on Escape, keyboard-navigable menus and tabs, visible focus rings, status shown with text and icons (not color alone), and `prefers-reduced-motion` support.

## Project structure

```
src/
  components/
    common/      Button, Field (inputs, password, checkbox), Modal, ConfirmDialog,
                 Badge, ProgressBar, Avatar, ActionMenu, EmptyState, Panel, Logo
    layout/      Sidebar, Header, DashboardLayout, RouteGuards
    dashboard/   StatCard, ProjectCard, TaskItem, TaskList, DeadlinePanel,
                 ActivityPanel, ProjectDetailsModal
    forms/       AuthLayout, ProjectFormModal, TaskFormModal, MemberFormModal,
                 DemoDataDialogs
    landing/     HeroPreview, ProductMockup
  context/       AuthContext (Supabase Auth), WorkspaceContext (all data + actions, auto-save), ToastContext
  lib/           supabase.js (client + config check), db.js (tables ↔ workspace mapping, sync, storage)
  data/          mockData.js (central demo data source)
  hooks/         useDismiss.js (click-outside / Escape)
  pages/         Landing, Login, Signup, ResetPassword, Dashboard, Projects, Tasks,
                 Team, Resources, Calendar, Settings, Help, NotFound
  styles/        landing.css, auth.css, app.css
  utils/         dateUtils.js, projectUtils.js, storage.js,
                 workspaceData.js (demo merge, clear, detection, migration)
  index.css      design tokens and shared component styles
supabase/
  schema.sql     tables, row-level security, profile trigger, storage bucket
scripts/
  setup-db.mjs   runs schema.sql against SUPABASE_DB_URL (called by npm run dev)
.env             your Supabase keys (git-ignored)
.env.example     the same file without keys, safe to commit
```

## How the data flows

- `WorkspaceContext` holds projects, tasks, members, resources and activity in one state object; changes are saved to Supabase automatically a moment after they happen.
- Project progress and all dashboard statistics are **calculated from tasks** (`utils/projectUtils.js`), so ticking a task updates every view at once.
- `DashboardLayout` owns the shared modals (new/edit project, new/edit task, project details, confirm) and passes open functions to pages through React Router's outlet context.
- Uploaded files go to Supabase Storage; the app shows them through short-lived signed links that refresh automatically.

## Tech

React 18, React Router 6, Vite 5, Supabase (`@supabase/supabase-js`), Lucide icons, plain CSS (custom properties for theming).
