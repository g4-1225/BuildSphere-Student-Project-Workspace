import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import AuthLayout from '../components/forms/AuthLayout';
import Button from '../components/common/Button';
import StatusScreen from '../components/common/StatusScreen';
import { PasswordField } from '../components/common/Field';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const MIN_PASSWORD = 8;

/** Opened from the "reset password" email. Supabase signs the user in from the link, then they choose a new password. */
export default function ResetPasswordPage() {
  const { user, loading, updatePassword } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [values, setValues] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    document.title = 'Choose a new password — BuildSphere';
  }, []);

  if (loading) return <StatusScreen loading title="Checking your reset link…" />;

  function setField(name, value) {
    setValues((v) => ({ ...v, [name]: value }));
    if (errors[name]) setErrors((e) => ({ ...e, [name]: undefined }));
    setFormError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const found = {};
    if (values.password.length < MIN_PASSWORD) found.password = `Use at least ${MIN_PASSWORD} characters.`;
    if (values.confirm !== values.password) found.confirm = 'Passwords don’t match.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await updatePassword(values.password);
      showToast('Password updated. You’re signed in.');
      navigate('/app', { replace: true });
    } catch (error) {
      setFormError(error.message);
      setSaving(false);
    }
  }

  return (
    <AuthLayout heading="Back to your projects in a moment" text="Choose a new password and you’ll go straight to your workspace.">
      <div className="auth-form">
        <h1 className="auth-form__title">Choose a new password</h1>
        {!user ? (
          <>
            <p className="auth-form__subtitle">This reset link is invalid or has expired.</p>
            <p className="auth-form__switch">
              <Link to="/login">Back to login</Link> and use “Forgot password?” to get a new link.
            </p>
          </>
        ) : (
          <>
            <p className="auth-form__subtitle">Signed in as {user.email}.</p>
            {formError && (
              <div className="form-alert" role="alert">
                <TriangleAlert size={18} aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}
            <form onSubmit={handleSubmit} noValidate className="form-stack">
              <PasswordField label="New password" required autoComplete="new-password" value={values.password} onChange={(e) => setField('password', e.target.value)} error={errors.password} />
              <PasswordField label="Confirm new password" required autoComplete="new-password" value={values.confirm} onChange={(e) => setField('confirm', e.target.value)} error={errors.confirm} />
              <Button type="submit" size="lg" block loading={saving}>{saving ? 'Saving…' : 'Save password'}</Button>
            </form>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
