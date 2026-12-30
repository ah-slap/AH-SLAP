import { type CSSProperties, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  decideJoinRequest,
  fetchPendingJoinRequests,
  type PendingJoinRequest,
} from '../services/adminApi';

const secondaryButtonStyle: CSSProperties = {
  padding: '0.6rem 1rem',
  borderRadius: '8px',
  border: '1px solid #cbd5e1',
  backgroundColor: '#ffffff',
  color: '#1e293b',
  fontWeight: 600,
  fontSize: '0.9rem',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const actionButtonStyle: CSSProperties = {
  flex: 1,
  marginTop: 0,
  padding: '0.6rem 1rem',
  borderRadius: '8px',
  fontWeight: 600,
  fontSize: '0.95rem',
  cursor: 'pointer',
};

const declineButtonStyle: CSSProperties = {
  ...actionButtonStyle,
  border: '1px solid #fca5a5',
  backgroundColor: '#fff1f2',
  color: '#b91c1c',
};

export default function AdminRequestsPage() {
  const navigate = useNavigate();
  const [requests, setRequests] = useState<PendingJoinRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processingIds, setProcessingIds] = useState<Record<number, boolean>>({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetchPendingJoinRequests()
      .then((data) => {
        if (active) setRequests(data);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load pending join requests');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleDecision = async (requestId: number, decision: 'approved' | 'declined') => {
    setError(null);
    setProcessingIds((prev) => ({ ...prev, [requestId]: true }));

    try {
      await decideJoinRequest(requestId, decision);
      setRequests((prev) => prev.filter((req) => req.id !== requestId));
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : `Failed to ${decision === 'approved' ? 'approve' : 'decline'} join request`
      );
    } finally {
      setProcessingIds((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredRequests = requests.filter((req) => {
    if (!normalizedQuery) return true;
    return (
      req.applicantName.toLowerCase().includes(normalizedQuery) ||
      req.applicantEmail.toLowerCase().includes(normalizedQuery) ||
      req.communityName.toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <main className="auth-container">
      <div className="auth-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            marginBottom: '0.5rem',
          }}
        >
          <h1 style={{ margin: 0 }}>Pending User Join Requests</h1>
          <button
            type="button"
            style={secondaryButtonStyle}
            onClick={() => navigate('/dashboard')}
          >
            Back to Dashboard
          </button>
        </div>

        <div style={{ margin: '1rem 0' }}>
          <label htmlFor="applicant-filter" style={{ display: 'block', marginBottom: '0.35rem' }}>
            Filter by applicant name, email, or community
          </label>
          <input
            id="applicant-filter"
            type="search"
            placeholder="Search name, email, or community..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '0.6rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {error && (
          <div
            role="alert"
            style={{
              padding: '0.75rem',
              marginBottom: '1rem',
              backgroundColor: '#fee2e2',
              color: '#991b1b',
              borderRadius: '8px',
            }}
          >
            {error}
          </div>
        )}

        {loading ? (
          <p>Loading pending requests...</p>
        ) : filteredRequests.length === 0 ? (
          !error && (
            <p style={{ color: '#475569', textAlign: 'center', margin: '1.5rem 0 0.5rem' }}>
              {requests.length === 0
                ? 'No pending user join requests.'
                : 'No matching requests found.'}
            </p>
          )
        ) : (
<ul
            style={{
              listStyle: 'none',
              padding: 0,
              paddingRight: '0.35rem',
              margin: 0,
              display: 'grid',
              gap: '0.75rem',
              maxHeight: '420px',
              overflowY: 'auto',
            }}
          >
            {filteredRequests.map((req) => {
              const isBusy = Boolean(processingIds[req.id]);
              return (
                <li
                  key={req.id}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '1rem',
                    backgroundColor: '#f8fafc',
                  }}
                >
                  <div style={{ marginBottom: '0.25rem' }}>
                    <strong>{req.applicantName}</strong> ({req.applicantEmail})
                  </div>
                  <div style={{ color: '#475569', fontSize: '0.92rem' }}>
                    Community: {req.communityName}
                  </div>
                  <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.85rem' }}>
                    <button
                      type="button"
                      className="primary-btn"
                      style={actionButtonStyle}
                      disabled={isBusy}
                      onClick={() => handleDecision(req.id, 'approved')}
                    >
                      {isBusy ? 'Processing...' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      style={declineButtonStyle}
                      disabled={isBusy}
                      onClick={() => handleDecision(req.id, 'declined')}
                    >
                      {isBusy ? 'Processing...' : 'Decline'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        </div>
    </main>
  );
}