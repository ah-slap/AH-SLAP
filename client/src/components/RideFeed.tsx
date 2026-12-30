import { useState, type FormEvent } from 'react';
import {
  cancelRidePost,
  cancelRideResponse,
  respondToRide,
  type RideFeedFilters,
  type RidePostDto,
  type RidePostType,
} from '../services/ridesReadAndContactApi';
import ContactShareModal from './ContactShareModal';
import RidePassengersModal from './RidePassengersModal';

export interface RideFeedProps {
  communityId: number;
  rides: RidePostDto[];
  loading: boolean;
  error: string | null;
  onFilterChange: (filters: RideFeedFilters) => void;
  onRideUpdated: (updatedRide: RidePostDto) => void;
  onRideRemoved: (postId: number) => void;
}

function formatDeparture(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return parsed.toLocaleString();
}

export default function RideFeed({
  communityId,
  rides,
  loading,
  error,
  onFilterChange,
  onRideUpdated,
  onRideRemoved,
}: RideFeedProps) {
  const [typeFilter, setTypeFilter] = useState<'' | RidePostType>('');
  const [originFilter, setOriginFilter] = useState('');
  const [destinationFilter, setDestinationFilter] = useState('');
  const [usernameFilter, setUsernameFilter] = useState('');
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [filterError, setFilterError] = useState<string | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const [busyPostId, setBusyPostId] = useState<number | null>(null);
  const [activeContactPost, setActiveContactPost] = useState<RidePostDto | null>(null);
  const [activePassengersPost, setActivePassengersPost] = useState<RidePostDto | null>(null);

  const handleApplyFilters = (e: FormEvent) => {
    e.preventDefault();
    setFilterError(null);

    let fromIso: string | undefined;
    let toIso: string | undefined;

    if (fromFilter) {
      const fromDate = new Date(fromFilter);
      if (Number.isNaN(fromDate.getTime())) {
        setFilterError('Invalid "From" date.');
        return;
      }
      fromIso = fromDate.toISOString();
    }

    if (toFilter) {
      const toDate = new Date(toFilter);
      if (Number.isNaN(toDate.getTime())) {
        setFilterError('Invalid "To" date.');
        return;
      }
      toIso = toDate.toISOString();
    }

    if (fromIso && toIso && new Date(fromIso).getTime() > new Date(toIso).getTime()) {
      setFilterError('Departure "From" time must be before or equal to "To" time.');
      return;
    }

    const filters: RideFeedFilters = {};
    if (typeFilter === 'offer' || typeFilter === 'request') {
      filters.type = typeFilter;
    }
    if (originFilter.trim() !== '') {
      filters.origin = originFilter.trim();
    }
    if (destinationFilter.trim() !== '') {
      filters.destination = destinationFilter.trim();
    }
    if (usernameFilter.trim() !== '') {
      filters.username = usernameFilter.trim();
    }
    if (fromIso) {
      filters.from = fromIso;
    }
    if (toIso) {
      filters.to = toIso;
    }

    onFilterChange(filters);
  };

  const handleClearFilters = () => {
    setTypeFilter('');
    setOriginFilter('');
    setDestinationFilter('');
    setUsernameFilter('');
    setFromFilter('');
    setToFilter('');
    setFilterError(null);
    onFilterChange({});
  };

  const handleRespond = async (ride: RidePostDto) => {
    setBusyPostId(ride.id);
    setActionError(null);
    try {
      const result = await respondToRide(communityId, ride.id);
      onRideUpdated({
        ...ride,
        hasResponded: result.status === 'accepted',
        myResponseStatus: result.status,
        seatsAvailable: result.seatsAvailable,
        status: result.postStatus,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to respond to ride.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleCancelResponse = async (ride: RidePostDto) => {
    setBusyPostId(ride.id);
    setActionError(null);
    try {
      const result = await cancelRideResponse(communityId, ride.id);
      onRideUpdated({
        ...ride,
        hasResponded: false,
        myResponseStatus: result.status,
        seatsAvailable: result.seatsAvailable,
        status: result.postStatus,
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to cancel ride response.'
      );
    } finally {
      setBusyPostId(null);
    }
  };

  const handleCancelPost = async (ride: RidePostDto) => {
    setBusyPostId(ride.id);
    setActionError(null);
    try {
      await cancelRidePost(communityId, ride.id);
      onRideRemoved(ride.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to cancel ride post.');
    } finally {
      setBusyPostId(null);
    }
  };

  return (
    <section aria-labelledby="ride-feed-heading" style={{ marginTop: '1.25rem' }}>
      <h2 id="ride-feed-heading">Community Ride Feed</h2>

      <form onSubmit={handleApplyFilters} aria-label="Filter community rides">
        <div className="filter-bar">
          <input
            type="text"
            aria-label="Search origin"
            className="filter-input"
            placeholder="Origin (e.g. Haifa)..."
            value={originFilter}
            onChange={(e) => setOriginFilter(e.target.value)}
          />

          <input
            type="text"
            aria-label="Search destination"
            className="filter-input"
            placeholder="Destination (e.g. Technion)..."
            value={destinationFilter}
            onChange={(e) => setDestinationFilter(e.target.value)}
          />
        </div>

        <div className="filter-bar">
          <select
            aria-label="Filter by ride type"
            className="filter-input"
            style={{ flex: '0 1 160px', minWidth: '140px' }}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as '' | RidePostType)}
          >
            <option value="">All Rides</option>
            <option value="offer">Ride Offers</option>
            <option value="request">Ride Requests</option>
          </select>

          <input
            type="text"
            aria-label="Search by username"
            className="filter-input"
            placeholder="Search by username..."
            value={usernameFilter}
            onChange={(e) => setUsernameFilter(e.target.value)}
          />
        </div>

        <div className="filter-bar">
          <label style={{ display: 'flex', flexDirection: 'column', flex: 1, fontSize: '0.85rem' }}>
            From
            <input
              type="datetime-local"
              aria-label="Departure from"
              className="filter-input"
              value={fromFilter}
              onChange={(e) => setFromFilter(e.target.value)}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', flex: 1, fontSize: '0.85rem' }}>
            To
            <input
              type="datetime-local"
              aria-label="Departure to"
              className="filter-input"
              value={toFilter}
              onChange={(e) => setToFilter(e.target.value)}
            />
          </label>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <button type="submit" className="primary-btn" style={{ width: 'auto' }}>
            Apply Filters
          </button>
          <button
            type="button"
            className="secondary-btn"
            onClick={handleClearFilters}
          >
            Clear Filters
          </button>
        </div>
      </form>

      {filterError && (
        <div role="alert" className="error-banner">
          {filterError}
        </div>
      )}

      {error && (
        <div role="alert" className="error-banner">
          {error}
        </div>
      )}

      {actionError && (
        <div role="alert" className="error-banner">
          {actionError}
        </div>
      )}

      {loading ? (
        <p>Loading rides...</p>
      ) : rides.length === 0 ? (
        <p>No rides match your current filters.</p>
      ) : (
        <div className="ride-feed-scroll" data-testid="ride-feed-scroll">
          <ul className="communities-list">
          {rides.map((ride) => {
            const isBusy = busyPostId === ride.id;
            const isCancelled = ride.status === 'cancelled';
            const myStatus =
              ride.myResponseStatus ?? (ride.hasResponded ? 'accepted' : null);
            const isPending = myStatus === 'pending';
            const isAccepted = myStatus === 'accepted';
            const isDeclined = myStatus === 'declined';
            const isRemoved = myStatus === 'removed';
            const pendingCount = ride.pendingCount ?? 0;
            const acceptedCount =
              ride.acceptedCount ?? Math.max(0, ride.seatsTotal - ride.seatsAvailable);
            const canRespond =
              !ride.isAuthor &&
              !isPending &&
              !isAccepted &&
              !isDeclined &&
              !isRemoved &&
              ride.status === 'open' &&
              (ride.postType === 'request' || ride.seatsAvailable > 0);

            return (
              <li key={ride.id} className="community-card">
                <div className="community-card-header">
                  <div>
                    <h3 className="community-title">
                      {ride.origin} &rarr; {ride.destination}
                    </h3>
                    <span className="community-code">
                      Posted by {ride.authorName}
                      {ride.isAuthor ? ' (You)' : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span
                      className={`status-badge ${
                        ride.postType === 'offer' ? 'badge-approved' : 'badge-pending'
                      }`}
                    >
                      {ride.postType === 'offer' ? 'Ride Offer' : 'Ride Request'}
                    </span>
                    <span
                      className={`status-badge ${
                        ride.status === 'open'
                          ? 'badge-approved'
                          : ride.status === 'matched'
                            ? 'badge-pending'
                            : 'badge-declined'
                      }`}
                    >
                      {ride.status === 'open'
                        ? 'Open'
                        : ride.status === 'matched'
                          ? 'Matched'
                          : 'Cancelled'}
                    </span>
                  </div>
                </div>

                <p style={{ margin: '0.4rem 0', fontSize: '0.9rem' }}>
                  <strong>Departure:</strong> {formatDeparture(ride.departureTime)}
                </p>

                <p style={{ margin: '0.25rem 0', fontSize: '0.9rem' }}>
                  {ride.postType === 'offer' ? (
                    <>
                      <strong>Seats Available:</strong> {ride.seatsAvailable} /{' '}
                      {ride.seatsTotal}
                    </>
                  ) : (
                    <>
                      <strong>Seats Needed:</strong> {ride.seatsTotal}
                    </>
                  )}
                </p>

                {ride.notes && (
                  <p className="community-description">{ride.notes}</p>
                )}

                <div
                  style={{
                    display: 'flex',
                    gap: '0.5rem',
                    marginTop: '0.75rem',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                  }}
                >
                  {ride.isAuthor && !isCancelled && (
                    <>
                      {ride.postType === 'offer' && (
                        <button
                          type="button"
                          className="primary-btn"
                          style={{ width: 'auto', marginTop: 0 }}
                          disabled={isBusy}
                          onClick={() => setActivePassengersPost(ride)}
                        >
                          {pendingCount > 0
                            ? `Manage Passengers (${pendingCount} pending)`
                            : `Manage Passengers (${acceptedCount}/${ride.seatsTotal})`}
                        </button>
                      )}
                      <button
                        type="button"
                        className="primary-btn"
                        style={{ width: 'auto', marginTop: 0 }}
                        disabled={isBusy}
                        onClick={() => setActiveContactPost(ride)}
                      >
                        View Contact Info
                      </button>
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={isBusy}
                        onClick={() => void handleCancelPost(ride)}
                      >
                        {isBusy ? 'Cancelling...' : 'Cancel Post'}
                      </button>
                    </>
                  )}

                  {!ride.isAuthor && isAccepted && !isCancelled && (
                    <>
                      <button
                        type="button"
                        className="primary-btn"
                        style={{ width: 'auto', marginTop: 0 }}
                        disabled={isBusy}
                        onClick={() => setActiveContactPost(ride)}
                      >
                        View Contact Info
                      </button>
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={isBusy}
                        onClick={() => void handleCancelResponse(ride)}
                      >
                        {isBusy ? 'Cancelling...' : 'Cancel Response'}
                      </button>
                    </>
                  )}

                  {!ride.isAuthor && isPending && !isCancelled && (
                    <>
                      <span className="status-badge badge-pending">
                        Pending Approval
                      </span>
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={isBusy}
                        onClick={() => void handleCancelResponse(ride)}
                      >
                        {isBusy ? 'Cancelling...' : 'Cancel Request'}
                      </button>
                    </>
                  )}

                  {!ride.isAuthor && (isDeclined || isRemoved) && !isCancelled && (
                    <button type="button" className="secondary-btn" disabled>
                      {isDeclined ? 'Request Declined' : 'Removed by Driver'}
                    </button>
                  )}

                  {canRespond && (
                    <button
                      type="button"
                      className="primary-btn"
                      style={{ width: 'auto', marginTop: 0 }}
                      disabled={isBusy}
                      onClick={() => void handleRespond(ride)}
                    >
                      {isBusy
                        ? 'Submitting...'
                        : ride.postType === 'offer'
                          ? 'Request Seat'
                          : 'Offer to Drive'}
                    </button>
                  )}

                  {!ride.isAuthor &&
                    !isAccepted &&
                    !isPending &&
                    !isDeclined &&
                    !isRemoved &&
                    !canRespond && (
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled
                      >
                        {isCancelled
                          ? 'Cancelled'
                          : ride.postType === 'offer' && ride.seatsAvailable <= 0
                            ? 'Full'
                            : 'Matched'}
                      </button>
                    )}
                </div>
              </li>
            );
          })}
          </ul>
        </div>
      )}

      {activeContactPost && (
        <ContactShareModal
          communityId={communityId}
          post={activeContactPost}
          onClose={() => setActiveContactPost(null)}
        />
      )}

      {activePassengersPost && (
        <RidePassengersModal
          communityId={communityId}
          post={
            rides.find((r) => r.id === activePassengersPost.id) ?? activePassengersPost
          }
          onRideUpdated={onRideUpdated}
          onClose={() => setActivePassengersPost(null)}
        />
      )}
    </section>
  );
}
