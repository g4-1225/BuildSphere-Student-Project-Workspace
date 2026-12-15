import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import PageHeader from './PageHeader';

const FAQS = [
  {
    q: 'How is project progress calculated?',
    a: 'Progress is the share of a project’s tasks that are marked complete. Tick or untick a task and the project card, statistics and team view update straight away.',
  },
  {
    q: 'Where is my data saved?',
    a: 'In Supabase. Your projects, tasks, team, resources and activity are saved to the database automatically as you work, so you can sign in from any device and find everything where you left it.',
  },
  {
    q: 'Can I invite real teammates?',
    a: 'Not yet. “Add Member” adds a person to your workspace so you can assign tasks, but no invitation email is sent.',
  },
  {
    q: 'What happens to files I add in Resources?',
    a: 'They are uploaded to private Supabase Storage. Only you can open or download them, from any device, and removing a resource deletes the file.',
  },
  {
    q: 'How do I load or clear sample data?',
    a: 'Open the profile menu in the top bar. “Load Demo Data” adds sample projects, tasks and teammates without touching your own records, and “Delete All Data” clears your workspace while keeping you signed in. Settings → “Reset workspace” does both in one step.',
  },
  {
    q: 'How do I reset my password?',
    a: 'On the login page choose “Forgot password?”. You’ll get an email with a link to set a new password.',
  },
];

export default function HelpPage() {
  return (
    <div className="page page--narrow">
      <PageHeader title="Help & Support" text="Answers to common questions about this workspace." />
      <p className="note note--block">
        <Info size={16} aria-hidden="true" />
        BuildSphere is a student project. There is no support team or help desk behind this page.
      </p>
      <section className="panel faq" aria-label="Frequently asked questions">
        {FAQS.map((item) => (
          <details key={item.q} className="faq__item">
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </section>
      <p className="muted small">
        Looking for your preferences? <Link to="/app/settings" className="link-btn">Open Settings</Link>
      </p>
    </div>
  );
}
