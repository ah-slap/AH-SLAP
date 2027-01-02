import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  fetchAdminOngoingRides,
  removeAdminRide,
  type AdminOngoingRideDto,
} from '../services/adminModerationApi';
import { fetchCommunities, type CommunityDto } from '../services/communitiesApi';

// Red-tinted outline button for the initial "Remove Ride" trigger
const dangerButtonStyle: CSSProperties = {
  padding: '0.5rem 0.9rem',
  borderRadius: '8px',
  border: '1px solid #fca5a5',
  backgroundColor: '#fff1f2',
  color: '#b91c1c',
  fontWeight: 600,
  fontSize: '0.9rem',
  cursor: 'pointer',
};

// Solid red button for the final "Confirm Remove" action
const confirmDangerButtonStyle: CSSProperties = {
  padding: '0.5rem 0.9rem',
  borderRadius: '8px',
  border: 'none',
  backgroundColor: '#dc2626',
  color: '#ffffff',
  fontWeight: 600,
  fontSize: '0.9rem',
  cursor: 'pointer',
};

/** Formats ISO departure timestamps into readable local date & time, falling back safely if invalid */
function formatDeparture(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function AdminOngoingRidesPage() {
  const navigate = useNavigate();

  // Communities where the logged-in user is an approved admin (populates the filter dropdown)
  const [adminCommunities, setAdminCommunities] = useState<CommunityDto[]>([]);
  // '' means "All Admin Communities"; otherwise holds a numeric communityId string like '10'
  const [selectedCommunityId, setSelectedCommunityId] = useState<string>('');

  // Ongoing rides list + loading/error/success feedback states
  const [rides, setRides] = useState<AdminOngoingRideDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Tracks which ride card currently has its inline confirmation panel open
  const [confirmingRideId, setConfirmingRideId] = useState<number | null>(null);
  // Tracks per-ride in-flight DELETE requests so only that card's buttons disable
  const [removingIds, setRemovingIds] = useState<Record<number, boolean>>({});

  // Effect 1: Load communities once on mount to build the community filter dropdown
  useEffect(() => {
    let active = true; // Prevents state updates if the component unmounts mid-request

    fetchCommunities()
      .then((all) => {
        if (!active) return;
        const managed = all.filter(
          (c) => c.membershipStatus === 'approved' && c.membershipRole === 'admin'
        );
        setAdminCommunities(managed);
      })
      .catch(() => {
        // Non-blocking: rides still load even if the dropdown metadata fails
      });

    return () => {
      active = false;
    };
  }, []);

  // Effect 2: Fetch ongoing rides on mount AND whenever the admin changes the community filter
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const communityIdParam =
      selectedCommunityId !== '' ? Number(selectedCommunityId) : undefined;

    fetchAdminOngoingRides(communityIdParam)
      .then((data) => {
        if (active) setRides(data);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load ongoing rides.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedCommunityId]);

  // Fast O(1) lookup map from communityId -> communityName (fallback if backend omits communityName)
  const communityNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const c of adminCommunities) {
      map.set(c.id, c.name);
    }
    return map;
  }, [adminCommunities]);

  /** Executes DELETE /api/admin/rides/:postId after the admin clicks "Confirm Remove" */
  const handleConfirmRemove = async (rideId: number) => {
    setError(null);
    setFeedback(null);
    setRemovingIds((prev) => ({ ...prev, [rideId]: true }));

    try {
      await removeAdminRide(rideId);
      // Remove the cancelled ride from the visible list
      setRides((prev) => prev.filter((ride) => ride.id !== rideId));
      setConfirmingRideId(null);
      setFeedback('Ride removed and all participants have been notified.');
    } catch (err: unknown) {
      // Keep the ride in the list and show an accessible alert banner on failure
      setError(err instanceof Error ? err.message : 'Failed to remove ride.');
    } finally {
      setRemovingIds((prev) => {
        const next = { ...prev };
        delete next[rideId];
        return next;
      });
    }
  };

  return (
    <main className="auth-container">
      {/* Reuses .dashboard-card (720px max-width) from index.css so participant rows have room */}
      <div className="auth-card dashboard-card">
        {/* Page Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap',
            marginBottom: '0.75rem',
          }}
        >
          <h1 style={{ margin: 0 }}>Ongoing Rides Monitor</h1>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => navigate('/dashboard')}
          >
            Back to Dashboard
          </button>
        </div>

        <p style={{ margin: '0 0 1rem', color: '#475569', fontSize: '0.92rem' }}>
          View active rides and all participants in communities you administer. Removing a
          ride cancels it immediately and notifies the author and responders.
        </p>

        {/* Community Filter Dropdown */}
        <div className="form-group">
          <label htmlFor="admin-rides-community-filter">Filter by community</label>
          <select
            id="admin-rides-community-filter"
            value={selectedCommunityId}
            onChange={(e) => {
              // Reset any open confirmation or previous status message when switching communities
              setFeedback(null);
              setConfirmingRideId(null);
              setSelectedCommunityId(e.target.value);
            }}
            style={{
              width: '100%',
              padding: '0.6rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              fontSize: '0.95rem',
            }}
          >
            <option value="">All Admin Communities</option>
            {adminCommunities.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {/* Error Alert Banner (role="alert" for screen readers & Vitest assertions) */}
        {error && (
          <div role="alert" className="error-banner">
            {error}
          </div>
        )}

        {/* Success Status Banner after removing a ride */}
        {feedback && (
          <div
            role="status"
            className="unlocked-state"
            style={{ marginBottom: '1rem' }}
          >
            {feedback}
          </div>
        )}

        {/* Main Content: Loading / Empty State / Scrollable Ride Cards */}
        {loading ? (
          <p>Loading ongoing rides...</p>
        ) : rides.length === 0 ? (
          !error && (
            <p style={{ color: '#475569', textAlign: 'center', margin: '1.5rem 0 0.5rem' }}>
              No ongoing rides found.
            </p>
          )
        ) : (
          /*
           * Pair C CSS Sync:
           * Once Pair C merges `.scrollable-list` (or their chosen class name) into index.css,
           * keep `className="scrollable-list"` (or update to their name) and remove inline maxHeight/overflowY/paddingRight.
           */
          <ul
            aria-label="Ongoing rides list"
            className="scrollable-list"
            style={{
              listStyle: 'none',
              padding: 0,
              paddingRight: '0.35rem',
              margin: 0,
              display: 'grid',
              gap: '0.85rem',
              maxHeight: '480px',
              overflowY: 'auto',
            }}
          >
            {rides.map((ride) => {
              const isBusy = Boolean(removingIds[ride.id]);
              const isConfirming = confirmingRideId === ride.id;
              const communityLabel =
                ride.communityName ||
                communityNameMap.get(ride.communityId) ||
                `Community #${ride.communityId}`;
              const responders = ride.participants?.responders ?? [];
              const author = ride.participants?.author;

              return (
                <li
                  key={ride.id}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '1rem',
                    backgroundColor: '#f8fafc',
                  }}
                >
                  {/* Card Header: Route, Community, Departure Time, Type & Status Badges */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '0.5rem',
                      flexWrap: 'wrap',
                      marginBottom: '0.5rem',
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: '1rem', color: '#0f172a' }}>
                        {ride.origin} → {ride.destination}
                      </strong>
                      <div style={{ fontSize: '0.85rem', color: '#475569' }}>
                        {communityLabel} · {formatDeparture(ride.departureTime)}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span className="status-badge badge-none">
                        {ride.postType === 'offer' ? 'Ride Offer' : 'Ride Request'}
                      </span>
                      <span
                        className={`status-badge ${
                          ride.status === 'matched' ? 'badge-approved' : 'badge-pending'
                        }`}
                      >
                        {ride.status === 'matched' ? 'Matched' : 'Open'}
                      </span>
                    </div>
                  </div>

                  {/* Seats & Optional Notes */}
                  <div style={{ fontSize: '0.88rem', color: '#334155', marginBottom: '0.75rem' }}>
                    Seats: <strong>{ride.seatsAvailable}</strong> / {ride.seatsTotal} available
                    {ride.notes ? ` · Notes: ${ride.notes}` : ''}
                  </div>

                  {/* Participants Box: Author + All Responders */}
                  <div
                    style={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      padding: '0.75rem',
                      marginBottom: '0.85rem',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '0.85rem',
                        fontWeight: 700,
                        color: '#0f172a',
                        marginBottom: '0.4rem',
                      }}
                    >
                      Participants
                    </div>

                    {/* Ride Author */}
                    {author && (
                      <div style={{ fontSize: '0.88rem', marginBottom: '0.4rem' }}>
                        <span
                          className="status-badge badge-approved"
                          style={{ marginRight: '0.4rem' }}
                        >
                          Author
                        </span>
                        <strong>{author.fullName}</strong>
                        {author.email ? ` (${author.email})` : ''}
                      </div>
                    )}

                    {/* Responders List */}
                    <div style={{ fontSize: '0.85rem', color: '#475569', marginTop: '0.35rem' }}>
                      <strong>Responders ({responders.length}):</strong>
                    </div>

                    {responders.length === 0 ? (
                      <div style={{ fontSize: '0.85rem', color: '#64748b', marginTop: '0.2rem' }}>
                        No responders yet.
                      </div>
                    ) : (
                      <ul
                        style={{
                          listStyle: 'none',
                          padding: 0,
                          margin: '0.35rem 0 0',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.3rem',
                        }}
                      >
                        {responders.map((resp) => (
                          <li
                            key={resp.userId}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.5rem',
                              fontSize: '0.86rem',
                            }}
                          >
                            <span>
                              {resp.fullName}
                              {resp.email ? ` (${resp.email})` : ''}
                            </span>
                            {resp.responseStatus && (
                              <span
                                className={`status-badge ${
                                  resp.responseStatus === 'accepted'
                                    ? 'badge-approved'
                                    : 'badge-pending'
                                }`}
                              >
                                {resp.responseStatus}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Two-Step Remove Ride Confirmation (prevents accidental deletion) */}
                  {isConfirming ? (
                    <div
                      role="region"
                      aria-label={`Confirm removal of ride ${ride.id}`}
                      style={{
                        backgroundColor: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: '8px',
                        padding: '0.75rem',
                      }}
                    >
                      <p
                        style={{
                          margin: '0 0 0.65rem',
                          fontSize: '0.88rem',
                          color: '#991b1b',
                        }}
                      >
                        Are you sure you want to remove this ride? It will be cancelled and
                        all participants (author and {responders.length} responder
                        {responders.length === 1 ? '' : 's'}) will be notified.
                      </p>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          style={confirmDangerButtonStyle}
                          disabled={isBusy}
                          onClick={() => void handleConfirmRemove(ride.id)}
                        >
                          {isBusy ? 'Removing...' : 'Confirm Remove'}
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={isBusy}
                          onClick={() => setConfirmingRideId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      style={dangerButtonStyle}
                      disabled={isBusy}
                      onClick={() => {
                        setError(null);
                        setFeedback(null);
                        setConfirmingRideId(ride.id);
                      }}
                    >
                      Remove Ride
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}