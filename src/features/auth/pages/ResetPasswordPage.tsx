import { useEffect, useState } from 'react';
import bradkenLogo from '../../../assets/bradken_logo.webp';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import { setPasswordAsync, clearError, clearSuccessMessage } from '../slice';
import { Button } from '../../../shared/components';

const MIN_LENGTH = 6;

const INPUT_CLASS =
  'w-full px-3 sm:px-4 py-2.5 sm:py-3 text-sm sm:text-base bg-white text-gray-900 placeholder-gray-400 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition';

// Public page the Forgot Password email links to:
//   <frontend>/reset-password?token=...   (see the backend's ForgotPasswordUseCase)
// Same light card layout as LoginPage.
export const ResetPasswordPage = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);

  const dispatch = useAppDispatch();
  const { isLoading, error, successMessage } = useAppSelector((state) => state.auth);

  useEffect(() => {
    dispatch(clearError());
    dispatch(clearSuccessMessage());
    return () => {
      dispatch(clearError());
      dispatch(clearSuccessMessage());
    };
  }, [dispatch]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (newPassword.trim().length < MIN_LENGTH) {
      setFieldError(`Password must be at least ${MIN_LENGTH} characters`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setFieldError('Passwords do not match');
      return;
    }
    setFieldError(null);
    await dispatch(setPasswordAsync({ token, newPassword, confirmPassword }));
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-gradient-to-br from-blue-50 to-cyan-100" style={{ colorScheme: 'light' }}>
      <div className="w-full max-w-md bg-white rounded-xl sm:rounded-2xl shadow-lg p-6 sm:p-8">
        <div className="text-center mb-6">
          <div className="flex justify-center mb-3 sm:mb-4">
            <img src={bradkenLogo} alt="Bradken" className="h-20 sm:h-24 w-auto object-contain" />
          </div>
          <span className="text-xl sm:text-2xl font-bold text-gray-800 text-center">Transformer Condition Monitoring</span>
          <p className="text-sm text-gray-600 mt-2">Set a new password</p>
        </div>

        {!token ? (
          <p className="text-red-800 text-sm bg-red-50 border border-red-200 rounded-lg p-3">
            This reset link is incomplete. Open the link from the email again, or request a new one from the login page.
          </p>
        ) : successMessage ? (
          <div className="bg-green-50 border border-green-200 rounded-lg p-3 sm:p-4 mb-4">
            <p className="text-green-800 text-sm font-medium">{successMessage}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                <p className="text-red-800 text-sm font-medium">{error}</p>
              </div>
            )}
            <div>
              <label htmlFor="newPassword" className="block text-xs sm:text-sm font-medium text-gray-900 mb-1.5 sm:mb-2">
                New password
              </label>
              <input
                id="newPassword"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setFieldError(null);
                }}
                placeholder={`At least ${MIN_LENGTH} characters`}
                className={`${INPUT_CLASS} border-gray-300`}
              />
            </div>
            <div>
              <label htmlFor="confirmPassword" className="block text-xs sm:text-sm font-medium text-gray-900 mb-1.5 sm:mb-2">
                Confirm new password
              </label>
              <input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setFieldError(null);
                }}
                className={`${INPUT_CLASS} ${fieldError ? 'border-red-400' : 'border-gray-300'}`}
              />
              {fieldError && <p className="text-red-600 text-xs mt-1">{fieldError}</p>}
            </div>
            <Button type="submit" isLoading={isLoading} fullWidth size="md" variant="primary">
              Set new password
            </Button>
          </form>
        )}

        <div className="text-center mt-5">
          <Link to="/login" className="text-sm font-medium text-gray-600 hover:text-gray-800">
            ← Back to login
          </Link>
        </div>
      </div>
    </div>
  );
};
