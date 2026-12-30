import { useEffect, useState } from 'react';
import {
  decideRidePassenger,
  fetchRidePassengers,
  removeRidePassenger,
  type RidePassengerDto,
  type RidePostDto,
} from '../services/ridesReadAndContactApi';

export interface RidePassengersModalProps {
  communityId: number;
  post: RidePostDto;
  onRideUpdated: (updatedRide: RidePostDto) => void;
  onClose: () => void;
}

export default function RidePassengersModal({
  communityId,
  post,
  onRideUpdated,
  onClose,
}: RidePassengersModalProps) {
  const [passengers, setPassengers] = useState<RidePassengerDto[]>([]);
  const [seatsAvailable, setSeatsAvailable] = useState(post.seatsAvailable);
  const [seatsTotal, setSeatsTotal] = useState(post.seatsTotal);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadPassengers() {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchRidePassengers(communityId, post.id);
        if (!cancelled) {
          setPassengers(data.passengers);
          setSeatsAvailable(data.seatsAvailable);
          setSeatsTotal(data.seatsTotal);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load passengers.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadPassengers();

    return () => {
      cancelled = true;
    };
  }, [communityId, post.id]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && busyId === null) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, busyId]);

  const handleDecision = async (
    passenger: RidePassengerDto,
    decision: 'approve' | 'decline'
  ) => {
    setBusyId(passenger.id);
    setError(null);
    try {
      const result = await decideRidePassenger(
        communityId,
        post.id,
        passenger.id,
        decision
      );

      setPassengers((prev) =>
        decision === 'approve'
          ? prev.map((p) => (p.id === passenger.id ? { ...p, status: 'accepted' } : p))
          : prev.filter((p) => p.id !== passenger.id)
      );
      setSeatsAvailable(result.seatsAvailable);
      onRideUpdated({
        ...post,
        seatsAvailable: result.seatsAvailable,
        status: result.postStatus,
        pendingCount: result.pendingCount,
        acceptedCount: result.acceptedCount,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Failed to ${decision} passenger.`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (passenger: RidePassengerDto) => {
    setBusyId(passenger.id);
    setError(null);
    try {
      const result = await removeRidePassenger(communityId, post.id, passenger.id);

      setPassengers((prev) => prev.filter((p) => p.id !== passenger.id));
      setSeatsAvailable(result.seatsAvailable);
      onRideUpdated({
        ...post,
        seatsAvailable: result.seatsAvailable,
        status: result.postStatus,
        pendingCount: result.pendingCount,
        acceptedCount: result.acceptedCount,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove passenger.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingPassengers = passengers.filter((p) => p.status === 'pending');
  const acceptedPassengers = passengers.filter((p) => p.status === 'accepted');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="passengers-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && busyId === null) {
          onClose();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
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
          maxWidth: '520px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          margin: 0,
          textAlign: 'left',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '0.75rem',
          }}
        >
          <h2 id="passengers-modal-title" style={{ margin: 0, fontSize: '1.25rem' }}>
            Manage Passengers
          </h2>
          <button
            type="button"
            className="secondary-btn"
            onClick={onClose}
            disabled={busyId !== null}
            aria-label="Close passengers dialog"
          >
            Close
          </button>
        </div>

        <p style={{ margin: '0 0 0.35rem', color: '#475569', fontSize: '0.9rem' }}>
          {post.origin} &rarr; {post.destination}
        </p>
        <p style={{ margin: '0 0 1rem', fontSize: '0.9rem' }}>
          <strong>Seats Available:</strong> {seatsAvailable} / {seatsTotal}
        </p>

        {loading && <p>Loading passengers...</p>}

        {error && (
          <div role="alert" className="error-banner">
            {error}
          </div>
        )}

        {!loading && (
          <>
            <section style={{ margin: '0.75rem 0' }} aria-labelledby="pending-passengers-heading">
              <h3
                id="pending-passengers-heading"
                style={{ margin: '0 0 0.6rem', fontSize: '1rem' }}
              >
                Pending Requests ({pendingPassengers.length})
              </h3>
              {pendingPassengers.length === 0 ? (
                <p style={{ color: '#475569', fontSize: '0.9rem' }}>
                  No pending passenger requests.
                </p>
              ) : (
                <ul className="notifications-list" style={{ margin: 0 }}>
                  {pendingPassengers.map((passenger) => {
                    const isBusy = busyId === passenger.id;
                    return (
                      <li key={passenger.id} className="notification-item">
                        <div>
                          <strong>{passenger.fullName}</strong>
                        </div>
                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                          <button
                            type="button"
                            className="primary-btn"
                            style={{ width: 'auto', marginTop: 0, padding: '0.35rem 0.7rem', fontSize: '0.8rem' }}
                            disabled={busyId !== null || seatsAvailable <= 0}
                            onClick={() => void handleDecision(passenger, 'approve')}
                          >
                            {isBusy ? 'Saving...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            className="secondary-btn"
                            disabled={busyId !== null}
                            onClick={() => void handleDecision(passenger, 'decline')}
                          >
                            Decline
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section style={{ margin: '0.75rem 0 0' }} aria-labelledby="accepted-passengers-heading">
              <h3
                id="accepted-passengers-heading"
                style={{ margin: '0 0 0.6rem', fontSize: '1rem' }}
              >
                Accepted Passengers ({acceptedPassengers.length})
              </h3>
              {acceptedPassengers.length === 0 ? (
                <p style={{ color: '#475569', fontSize: '0.9rem' }}>
                  No accepted passengers yet.
                </p>
              ) : (
                <ul className="notifications-list" style={{ margin: 0 }}>
                  {acceptedPassengers.map((passenger) => {
                    const isBusy = busyId === passenger.id;
                    return (
                      <li key={passenger.id} className="notification-item">
                        <div>
                          <strong>{passenger.fullName}</strong>
                        </div>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={busyId !== null}
                          onClick={() => void handleRemove(passenger)}
                        >
                          {isBusy ? 'Removing...' : 'Remove'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
