import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type { UserDto } from '../services/api';
import type { CommunityDto } from '../services/communitiesApi';
import {
  ApiError,
  fetchCommunityDetails,
  fetchCommunityRides,
  type RideFeedFilters,
  type RidePostDto,
} from '../services/ridesReadAndContactApi';
import RideFeed from '../components/RideFeed';
import CreateRideForm from '../components/CreateRideForm';

function readStoredUser(): UserDto | null {
  const raw = sessionStorage.getItem('currentUser');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserDto;
  } catch {
    return null;
  }
}

export default function CommunityPage() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  const [user] = useState<UserDto | null>(readStoredUser);
  const [community, setCommunity] = useState<CommunityDto | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);

  const [rides, setRides] = useState<RidePostDto[]>([]);
  const [ridesLoading, setRidesLoading] = useState(false);
  const [ridesError, setRidesError] = useState<string | null>(null);
  const [activeFilters, setActiveFilters] = useState<RideFeedFilters>({});
  const [isCreateRideOpen, setIsCreateRideOpen] = useState(false);

  const communityId = Number(id);
  const isValidCommunityId = Number.isInteger(communityId) && communityId > 0;

  const loadRides = useCallback(
    async (filters: RideFeedFilters) => {
      if (!isValidCommunityId) return;
      setRidesLoading(true);
      setRidesError(null);
      try {
        const data = await fetchCommunityRides(communityId, filters);
        setRides(data);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          sessionStorage.removeItem('currentUser');
          sessionStorage.removeItem('authToken');
          setUnauthorized(true);
          return;
        }
        setRidesError(
          err instanceof Error ? err.message : 'Failed to load community rides.'
        );
      } finally {
        setRidesLoading(false);
      }
    },
    [communityId, isValidCommunityId]
  );

  useEffect(() => {
    if (!user) return;
    if (!isValidCommunityId) {
      setPageLoading(false);
      setPageError('Invalid community ID.');
      return;
    }

    let cancelled = false;

    async function loadPage() {
      setPageLoading(true);
      setPageError(null);
      try {
        const details = await fetchCommunityDetails(communityId);
        if (cancelled) return;
        setCommunity(details);
        await loadRides(activeFilters);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          sessionStorage.removeItem('currentUser');
          sessionStorage.removeItem('authToken');
          setUnauthorized(true);
          return;
        }
        if (err instanceof ApiError && err.status === 403) {
          setPageError(
            err.message ||
              'Access denied. You must be an approved member of this community.'
          );
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setPageError(err.message || 'Community not found.');
          return;
        }
        setPageError(
          err instanceof Error ? err.message : 'Failed to load community.'
        );
      } finally {
        if (!cancelled) {
          setPageLoading(false);
        }
      }
    }

    void loadPage();
    return () => {
      cancelled = true;
    };
    // Initial load when entering a community; subsequent filter updates call loadRides directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [communityId, isValidCommunityId, user]);

  if (!user || unauthorized) {
    return <Navigate to="/login" replace />;
  }

  const handleFilterChange = (nextFilters: RideFeedFilters) => {
    setActiveFilters(nextFilters);
    void loadRides(nextFilters);
  };

  const handleRideCreated = (createdRide: RidePostDto) => {
    setRides((prev) => [
      createdRide,
      ...prev.filter((ride) => ride.id !== createdRide.id),
    ]);
  };

  const handleRideUpdated = (updatedRide: RidePostDto) => {
    setRides((prev) =>
      prev.map((ride) => (ride.id === updatedRide.id ? updatedRide : ride))
    );
  };

  const handleRideRemoved = (postId: number) => {
    setRides((prev) => prev.filter((ride) => ride.id !== postId));
  };

  return (
    <main className="auth-container">
      <div className="auth-card dashboard-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            marginBottom: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            className="secondary-btn"
            onClick={() => navigate('/dashboard')}
          >
            &larr; Back to Dashboard
          </button>
          {community && (
            <span className="status-badge badge-approved">
              {community.membershipRole === 'admin'
                ? 'Community Admin'
                : 'Approved Member'}
            </span>
          )}
        </div>

        {pageLoading && <p>Loading community...</p>}

        {!pageLoading && pageError && (
          <div role="alert" className="error-banner">
            {pageError}
          </div>
        )}

        {!pageLoading && !pageError && community && (
          <>
            <header
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '1rem',
                flexWrap: 'wrap',
                marginBottom: '1rem',
              }}
            >
              <div>
                <h1 style={{ marginBottom: '0.25rem' }}>{community.name}</h1>
                {community.membershipRole === 'admin' && community.code && (
                  <span className="community-code">Access Code: {community.code}</span>
                )}
                {community.description && (
                  <p className="community-description">{community.description}</p>
                )}
              </div>
              <button
                type="button"
                className="primary-btn"
                style={{ width: 'auto', marginTop: 0 }}
                onClick={() => setIsCreateRideOpen(true)}
              >
                Post a Ride
              </button>
            </header>

            <CreateRideForm
              communityId={communityId}
              isOpen={isCreateRideOpen}
              onClose={() => setIsCreateRideOpen(false)}
              onRideCreated={handleRideCreated}
            />

            <RideFeed
              communityId={communityId}
              rides={rides}
              loading={ridesLoading}
              error={ridesError}
              onFilterChange={handleFilterChange}
              onRideUpdated={handleRideUpdated}
              onRideRemoved={handleRideRemoved}
            />
          </>
        )}
      </div>
    </main>
  );
}
