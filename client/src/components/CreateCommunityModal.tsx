import { useEffect, useState, type FormEvent } from 'react';
import type { UserDto } from '../services/api';
import { createCommunity, type CommunityDto } from '../services/communitiesApi';

export interface CreateCommunityModalProps {
  isOpen?: boolean;
  onClose: () => void;
  onCreated: (community: CommunityDto, updatedUser: UserDto | null) => void;
}

interface FieldErrors {
  name?: string;
  code?: string;
}

function updateStoredUserAsAdmin(
  communityId: number,
  responseRole?: 'admin' | 'user',
  responseAdminIds?: number[]
): UserDto | null {
  const raw = sessionStorage.getItem('currentUser');
  if (!raw) return null;

  try {
    const current = JSON.parse(raw) as UserDto;
    const existingIds = Array.isArray(current.adminCommunityIds)
      ? current.adminCommunityIds
      : [];
    const nextAdminIds = Array.isArray(responseAdminIds)
      ? Array.from(new Set([...responseAdminIds, communityId]))
      : Array.from(new Set([...existingIds, communityId]));

    const updated: UserDto = {
      ...current,
      role: responseRole ?? 'admin',
      adminCommunityIds: nextAdminIds,
    };

    sessionStorage.setItem('currentUser', JSON.stringify(updated));
    return updated;
  } catch {
    return null;
  }
}

export default function CreateCommunityModal({
  isOpen = true,
  onClose,
  onCreated,
}: CreateCommunityModalProps) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) {
    return null;
  }

  const validate = (): FieldErrors => {
    const errors: FieldErrors = {};
    if (!name.trim()) {
      errors.name = 'Community name is required';
    }
    if (!code.trim()) {
      errors.code = 'Community code is required';
    }
    return errors;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await createCommunity({
        name: name.trim(),
        code: code.trim(),
        description: description.trim(),
      });

      const createdCommunity: CommunityDto = {
        ...result.community,
        membershipStatus: 'approved',
        membershipRole: 'admin',
      };

      const updatedUser = updateStoredUserAsAdmin(
        createdCommunity.id,
        result.role,
        result.adminCommunityIds
      );

      setName('');
      setCode('');
      setDescription('');
      setFieldErrors({});
      onCreated(createdCommunity, updatedUser);
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to create community.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-community-heading"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        zIndex: 1000,
      }}
    >
      <div
        className="auth-card"
        style={{
          maxWidth: '480px',
          width: '100%',
          margin: 0,
          textAlign: 'left',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1rem',
          }}
        >
          <h2 id="create-community-heading" style={{ margin: 0, fontSize: '1.25rem' }}>
            Create Community
          </h2>
          <button
            type="button"
            className="secondary-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
          >
            Close
          </button>
        </div>

        {submitError && (
          <div role="alert" className="error-banner">
            {submitError}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate>
          <div className="form-group">
            <label htmlFor="create-community-name">Name</label>
            <input
              id="create-community-name"
              name="name"
              type="text"
              value={name}
              disabled={submitting}
              className={fieldErrors.name ? 'input-error' : undefined}
              placeholder="e.g. Technion North Commuters"
              onChange={(e) => {
                setName(e.target.value);
                if (fieldErrors.name) {
                  setFieldErrors((prev) => ({ ...prev, name: undefined }));
                }
              }}
            />
            {fieldErrors.name && <p className="error-text">{fieldErrors.name}</p>}
          </div>

          <div className="form-group">
            <label htmlFor="create-community-code">Code</label>
            <input
              id="create-community-code"
              name="code"
              type="text"
              value={code}
              disabled={submitting}
              className={fieldErrors.code ? 'input-error' : undefined}
              placeholder="e.g. TECH-NORTH"
              onChange={(e) => {
                setCode(e.target.value);
                if (fieldErrors.code) {
                  setFieldErrors((prev) => ({ ...prev, code: undefined }));
                }
              }}
            />
            {fieldErrors.code && <p className="error-text">{fieldErrors.code}</p>}
          </div>

          <div className="form-group">
            <label htmlFor="create-community-description">Description (optional)</label>
            <textarea
              id="create-community-description"
              name="description"
              rows={3}
              value={description}
              disabled={submitting}
              placeholder="Describe routes, schedules, or who this community is for"
              onChange={(e) => setDescription(e.target.value)}
              style={{
                width: '100%',
                padding: '0.625rem 0.75rem',
                fontSize: '1rem',
                fontFamily: 'inherit',
                color: '#1e293b',
                background: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                resize: 'vertical',
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              gap: '0.75rem',
              justifyContent: 'flex-end',
              marginTop: '1rem',
            }}
          >
            <button
              type="button"
              className="secondary-btn"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-btn"
              disabled={submitting}
              style={{ width: 'auto', marginTop: 0 }}
            >
              {submitting ? 'Creating...' : 'Create Community'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
