import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppDispatch } from '../../../app/store/hooks';
import { changePasswordAsync, logoutAsync } from '../slice';
import { ADMIN_UI } from '../../../shared/theme/adminUiStyles';

const MIN_LENGTH = 6; // same rule as the backend (ChangePasswordUseCase.MIN_LENGTH)
const LOGOUT_DELAY_MS = 2500;

interface FormValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const EMPTY: FormValues = { currentPassword: '', newPassword: '', confirmPassword: '' };

// Any logged-in user changing their own password, including the built-in
// admin (which can't use Forgot Password). The backend ends every session
// for the user on success, so this page logs out and returns to /login.
const ChangePasswordPage = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof FormValues, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(async () => {
      await dispatch(logoutAsync());
      navigate('/login', { replace: true });
    }, LOGOUT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [done, dispatch, navigate]);

  const validate = (): boolean => {
    const next: Partial<Record<keyof FormValues, string>> = {};
    if (values.currentPassword === '') next.currentPassword = 'Enter your current password';
    if (values.newPassword.trim().length < MIN_LENGTH) next.newPassword = `At least ${MIN_LENGTH} characters`;
    if (values.confirmPassword !== values.newPassword) next.confirmPassword = 'Passwords do not match';
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!validate()) return;
    setError(null);
    setSaving(true);
    try {
      await dispatch(changePasswordAsync(values)).unwrap();
      setDone(true);
    } catch (err) {
      setError(typeof err === 'string' ? err : 'Could not change password');
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof FormValues, label: string, autoComplete: string) => (
    <div>
      <label className={ADMIN_UI.DETAILVIEW.FIELD_TITLE} style={{ fontSize: ADMIN_UI.DETAILVIEW.FIELD_TEXT_SIZE }}>
        {label} <span className="text-red-500">*</span>
      </label>
      <input
        type="password"
        autoComplete={autoComplete}
        value={values[key]}
        disabled={saving || done}
        onChange={(e) => {
          setValues({ ...values, [key]: e.target.value });
          setFieldErrors({ ...fieldErrors, [key]: undefined });
        }}
        className={ADMIN_UI.DETAILVIEW.FIELD_TEXT_INPUT}
        style={{ fontSize: ADMIN_UI.DETAILVIEW.FIELD_TEXT_SIZE }}
      />
      {fieldErrors[key] && <p className="text-red-500 text-sm">{fieldErrors[key]}</p>}
    </div>
  );

  return (
    <div className={ADMIN_UI.DETAILVIEW.BODY_BACKGROUND}>
      <div className="max-w-md">
        <h1 className={`${ADMIN_UI.DETAILVIEW.PAGE_TITLE} mb-6`}>Change Password</h1>

        <form onSubmit={handleSubmit} className="space-y-5">
          {field('currentPassword', 'Current password', 'current-password')}
          {field('newPassword', 'New password', 'new-password')}
          {field('confirmPassword', 'Confirm new password', 'new-password')}

          {error && (
            <div className="px-3 py-2 rounded-md bg-status-critical-soft text-status-critical text-sm font-medium">{error}</div>
          )}
          {done && (
            <div className="px-3 py-2 rounded-md bg-green-50 text-green-800 text-sm font-medium">
              Password changed. Logging you out - please log in with your new password.
            </div>
          )}

          <button
            type="submit"
            disabled={saving || done}
            className="bg-(--primary-color) hover:bg-(--primary-color) text-white px-8 py-3 rounded-lg font-semibold transition flex items-center gap-2 disabled:opacity-50"
          >
            {saving && <i className="pi pi-spin pi-spinner" style={{ fontSize: '1rem' }} />}
            {saving ? 'Saving...' : 'Change password'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default ChangePasswordPage;
