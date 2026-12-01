import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import Modal from './Modal.jsx';
import GoogleAuthButton from './GoogleAuthButton.jsx';
import { api, errorMessage } from '../services/api.js';

function DeleteAccountButton({ onDeleted }) {
  const [isOpen, setIsOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    if (!password) return;

    setDeleting(true);
    setError('');
    try {
      await api.delete('/auth/account', { data: { password } });
      onDeleted();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to delete your account.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleGoogleCredential = async (googleCredential) => {
    const confirmed = window.confirm(
      'This will permanently delete your TutorRush account. Continue?'
    );
    if (!confirmed) return;

    setDeleting(true);
    setError('');
    try {
      await api.delete('/auth/account', {
        data: { googleCredential },
      });
      onDeleted();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to delete your account.'));
    } finally {
      setDeleting(false);
    }
  };

  const closeDialog = () => {
    if (deleting) return;
    setIsOpen(false);
    setPassword('');
    setError('');
  };

  return (
    <>
      <button
        type="button"
        className="account-delete-button"
        onClick={() => setIsOpen(true)}
      >
        <Trash2 size={17} />
        Delete account
      </button>
      <Modal
        isOpen={isOpen}
        onClose={closeDialog}
        title="Delete your account"
        closeOnOverlay={!deleting}
      >
        <div className="account-delete-form">
          <p>
            This permanently removes your personal profile details and disables
            sign-in. Completed appointment and payment records are retained with
            identifying details removed. Resolve active appointments and refunds first.
          </p>
          {error && <div className="auth-error" role="alert">{error}</div>}

          <form onSubmit={handlePasswordSubmit}>
            <div className="form-group">
              <label htmlFor="delete-account-password">Confirm with your current password</label>
              <input
                id="delete-account-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={deleting}
              />
            </div>
            <div className="account-delete-actions">
              <button
                type="button"
                className="student-profile-reset-button"
                onClick={closeDialog}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="account-delete-confirm-button"
                disabled={deleting || !password}
              >
                {deleting ? 'Deleting...' : 'Permanently delete account'}
              </button>
            </div>
          </form>

          {import.meta.env.VITE_GOOGLE_CLIENT_ID && (
            <>
              <div className="auth-divider auth-google-divider">
                <span>OR CONFIRM WITH GOOGLE</span>
              </div>
              <GoogleAuthButton
                text="continue_with"
                onCredential={handleGoogleCredential}
                onError={setError}
              />
              {deleting && <p role="status">Verifying and deleting your account…</p>}
            </>
          )}
        </div>
      </Modal>
    </>
  );
}

export default DeleteAccountButton;
