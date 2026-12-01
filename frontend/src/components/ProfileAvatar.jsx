import { useRef, useState } from 'react';
import { Camera, UserRound } from 'lucide-react';
import AuthContext from '../context/AuthContext.jsx';
import { api, errorMessage } from '../services/api.js';
import { useContext } from 'react';

function initialsFor(name) {
  return String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toUpperCase())
    .join('') || 'U';
}

function ProfileAvatar({ user, className = '', editable = false, initials }) {
  const auth = useContext(AuthContext);
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fallback = initials || initialsFor(user?.name);

  const handleSelect = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Profile photo must be 2 MB or smaller.');
      return;
    }

    const formData = new FormData();
    formData.append('avatar', file);
    setUploading(true);
    setError('');
    try {
      const { data } = await api.post('/auth/avatar', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      auth?.setUser?.(data.user);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to upload your profile photo.'));
    } finally {
      setUploading(false);
    }
  };

  const photo = user?.avatarUrl;
  const handleRemove = async () => {
    setUploading(true);
    setError('');
    try {
      const { data } = await api.delete('/auth/avatar');
      auth?.setUser?.(data.user);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to remove your profile photo.'));
    } finally {
      setUploading(false);
    }
  };

  if (!editable) {
    return (
      <span className={className} aria-hidden="true">
        {photo ? <img src={photo} alt="" referrerPolicy="no-referrer" /> : <span>{fallback || <UserRound size={22} />}</span>}
      </span>
    );
  }

  return (
    <div className="profile-avatar-edit-wrap">
      <button
        type="button"
        className={className}
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
        aria-label={uploading ? 'Uploading profile photo' : 'Change profile photo'}
        title="Upload profile photo (optional)"
      >
        {photo ? <img src={photo} alt="Your profile" referrerPolicy="no-referrer" /> : <span>{fallback}</span>}
        <span className="profile-avatar-camera">
          <Camera size={15} />
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={handleSelect}
      />
      {uploading && <small className="profile-avatar-feedback" role="status">{photo ? 'Updating photo…' : 'Uploading photo…'}</small>}
      {user?.hasCustomAvatar && (
        <button type="button" className="profile-avatar-remove" onClick={handleRemove} disabled={uploading}>
          Remove photo
        </button>
      )}
      {error && <small className="profile-avatar-error" role="alert">{error}</small>}
    </div>
  );
}

export default ProfileAvatar;
