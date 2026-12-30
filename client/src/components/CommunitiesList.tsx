import { useEffect, useState, type CSSProperties } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import type { UserDto } from '../services/api';
import {
  fetchCommunities,
  leaveCommunity,
  requestJoinCommunity,
  type CommunityDto,
  type MembershipStatus,
} from '../services/communitiesApi';
import CreateCommunityModal from './CreateCommunityModal';

export interface CommunitiesListProps {
  onUserUpdated?: (user: UserDto | null) => void;
}

const STATUS_LABELS: Record<MembershipStatus, string> = {
  none: 'Not Joined',
  pending: 'Pending approval',
  approved: 'Approved',
  declined: 'Declined',
};

function updateStoredUserAfterLeave(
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
      ? responseAdminIds
      : existingIds.filter((id) => id !== communityId);

    const nextRole: 'admin' | 'user' =
      responseRole ?? (nextAdminIds.length > 0 ? 'admin' : 'user');

    const updated: UserDto = {
      ...current,
      role: nextRole,
      adminCommunityIds: nextAdminIds,
    };

    sessionStorage.setItem('currentUser', JSON.stringify(updated));
    return updated;
  } catch {
    return null;
  }
}

function EnterCommunityLink({ communityId }: { communityId: number }) {
  const inRouter = useInRouterContext();
  const target = `/communities/${communityId}`;
  const linkStyle: CSSProperties = {
    display: 'inline-block',
    width: 'auto',
    marginTop: 0,
    textDecoration: 'none',
    textAlign: 'center',
  };

  if (inRouter) {
    return (
      <Link to={target} className="primary-btn" style={linkStyle}>
        Enter Community
      </Link>
    );
  }

  return (
    <a href={target} className="primary-btn" style={linkStyle}>
      Enter Community
    </a>
  );
}

export default function CommunitiesList({
  onUserUpdated,
}: CommunitiesListProps = {}) {
  const [communities, setCommunities] = useState<CommunityDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<number | null>(null);
  const [confirmingLeaveId, setConfirmingLeaveId] = useState<number | null>(null);
  const [leavingId, setLeavingId] = useState<number | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchCommunities();
        if (!cancelled) {
          setCommunities(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load communities.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleJoin = async (communityId: number) => {
    setJoiningId(communityId);
    setError(null);
    try {
      const membership = await requestJoinCommunity(communityId);
      setCommunities((prev) =>
        prev.map((c) =>
          c.id === communityId
            ? {
                ...c,
                membershipStatus: membership.status,
                membershipRole: membership.role,
              }
            : c
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit join request.');
    } finally {
      setJoiningId(null);
    }
  };

  const handleLeave = async (communityId: number) => {
    setLeavingId(communityId);
    setError(null);
    try {
      const result = await leaveCommunity(communityId);
      setCommunities((prev) =>
        prev.map((c) =>
          c.id === communityId
            ? {
                ...c,
                membershipStatus: 'none',
                membershipRole: null,
              }
            : c
        )
      );
      const updatedUser = updateStoredUserAfterLeave(
        communityId,
        result?.role,
        result?.adminCommunityIds
      );
      onUserUpdated?.(updatedUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to leave community.');
    } finally {
      setLeavingId(null);
      setConfirmingLeaveId(null);
    }
  };

  const handleCommunityCreated = (
    createdCommunity: CommunityDto,
    updatedUser: UserDto | null
  ) => {
    setError(null);
    setCommunities((prev) => {
      if (prev.some((c) => c.id === createdCommunity.id)) {
        return prev;
      }
      return [...prev, createdCommunity];
    });
    onUserUpdated?.(updatedUser);
  };

  const myCommunities = communities.filter(
    (community) => community.membershipStatus === 'approved'
  );
  const publicCommunities = communities.filter(
    (community) => community.membershipStatus !== 'approved'
  );
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredPublicCommunities = normalizedSearch
    ? publicCommunities.filter(
        (community) =>
          community.name.toLowerCase().includes(normalizedSearch) ||
          community.description.toLowerCase().includes(normalizedSearch)
      )
    : publicCommunities;

  const renderCommunityCard = (community: CommunityDto) => {
    const isApproved = community.membershipStatus === 'approved';
    const isJoining = joiningId === community.id;
    const isLeaving = leavingId === community.id;
    const isConfirmingLeave = confirmingLeaveId === community.id;

    return (
      <li key={community.id} className="community-card">
        <div className="community-card-header">
          <div>
            <h3 className="community-title">{community.name}</h3>
          </div>
          <span className={`status-badge badge-${community.membershipStatus}`}>
            {STATUS_LABELS[community.membershipStatus]}
            {isApproved && community.membershipRole === 'admin' ? ' (Admin)' : ''}
          </span>
        </div>

        {community.description && (
          <p className="community-description">{community.description}</p>
        )}

        {community.membershipStatus === 'none' && (
          <>
            <div className="locked-state">
              Community services are locked until you join and receive admin approval.
            </div>
            <button
              type="button"
              className="primary-btn"
              disabled={isJoining}
              onClick={() => void handleJoin(community.id)}
            >
              {isJoining ? 'Requesting...' : 'Join'}
            </button>
          </>
        )}

        {community.membershipStatus === 'pending' && (
          <div className="locked-state">
            Your request is pending approval. You do not have access to this
            community&apos;s services until an admin approves you.
          </div>
        )}

        {community.membershipStatus === 'declined' && (
          <>
            <div className="locked-state">
              Your join request was declined. Access to this community&apos;s services
              is locked.
            </div>
            <button
              type="button"
              className="primary-btn"
              disabled={isJoining}
              onClick={() => void handleJoin(community.id)}
            >
              {isJoining ? 'Reapplying...' : 'Reapply'}
            </button>
          </>
        )}

        {isApproved && (
          <>
            <div className="unlocked-state">
              Access granted — you are an approved member of this community.
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                marginTop: '0.75rem',
              }}
            >
              <EnterCommunityLink communityId={community.id} />

              {isConfirmingLeave ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: '0.85rem', color: '#475569' }}>
                    Leave this community?
                  </span>
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={isLeaving}
                    onClick={() => void handleLeave(community.id)}
                  >
                    {isLeaving ? 'Leaving...' : 'Confirm Leave'}
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={isLeaving}
                    onClick={() => setConfirmingLeaveId(null)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={isLeaving}
                  onClick={() => {
                    setError(null);
                    setConfirmingLeaveId(community.id);
                  }}
                >
                  Leave
                </button>
              )}
            </div>
          </>
        )}
      </li>
    );
  };

  return (
    <div className="communities-wrapper">
      {error && (
        <div role="alert" className="error-banner">
          {error}
        </div>
      )}

      <section aria-labelledby="my-communities-heading">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap',
            marginBottom: '0.5rem',
          }}
        >
          <h2 id="my-communities-heading" style={{ margin: 0 }}>
            My Communities
          </h2>
          <button
            type="button"
            className="primary-btn"
            style={{ width: 'auto', marginTop: 0 }}
            onClick={() => setIsCreateModalOpen(true)}
          >
            Create Community
          </button>
        </div>

        {!loading &&
          (myCommunities.length === 0 ? (
            <p>You are not a member or admin of any communities yet.</p>
          ) : (
            <ul className="communities-list">
              {myCommunities.map((community) => renderCommunityCard(community))}
            </ul>
          ))}
      </section>

      <section aria-labelledby="communities-heading">
        <h2 id="communities-heading">Public Carpooling Communities</h2>

        {loading ? (
          <p>Loading communities...</p>
        ) : communities.length === 0 ? (
          <p>No communities available right now.</p>
        ) : (
          <>
            <div className="filter-bar" style={{ marginTop: '0.75rem' }}>
              <input
                type="text"
                aria-label="Search public communities"
                className="filter-input"
                placeholder="Search public communities..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {filteredPublicCommunities.length === 0 ? (
              <p>
                {normalizedSearch
                  ? 'No public communities match your search.'
                  : 'You are already a member of all available communities.'}
              </p>
            ) : (
              <ul className="communities-list">
                {filteredPublicCommunities.map((community) =>
                  renderCommunityCard(community)
                )}
              </ul>
            )}
          </>
        )}
      </section>

      <CreateCommunityModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreated={handleCommunityCreated}
      />
    </div>
  );
}
