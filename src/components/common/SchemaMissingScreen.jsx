import StatusScreen from './StatusScreen';
import Button from './Button';

/** Shown when Supabase answers but the BuildSphere tables don't exist yet. */
export default function SchemaMissingScreen({ onRetry }) {
  return (
    <StatusScreen
      tone="error"
      title="Your Supabase database isn’t set up yet"
      action={<Button onClick={onRetry}>I’ve done this, try again</Button>}
    >
      <p>BuildSphere connected to Supabase, but its tables haven’t been created. Pick one of these:</p>
      <ol>
        <li>
          <strong>Automatic:</strong> paste your database connection string into <code>SUPABASE_DB_URL</code> in{' '}
          <code>.env</code>, then stop and re-run <code>npm run dev</code>. The tables are created for you.
        </li>
        <li>
          <strong>Manual:</strong> open your Supabase project → <em>SQL Editor</em> → <em>New query</em>, paste the contents of{' '}
          <code>supabase/schema.sql</code> and click <em>Run</em>.
        </li>
      </ol>
    </StatusScreen>
  );
}
