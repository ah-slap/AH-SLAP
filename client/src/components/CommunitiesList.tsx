import { useEffect, useState } from 'react';
import {
  fetchCommunities,
  requestJoinCommunity,
  type CommunityDto,
  type MembershipStatus,
} from '../services/communitiesApi';

const STATUS_LABELS: Record<MembershipStatus, string> = {
  none: 'Not Joined',
  pending: 'Pending approval',
  approved: 'Approved',
  declined: 'Declined',
};

export default function CommunitiesList() {
  const [communities, setCommunities] = useState<CommunityDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<number | null>(null);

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

  if (loading) {
    return <p>Loading communities...</p>;
  }

  return (
    <div className="communities-wrapper">
      {error && (
        <div role="alert" className="error-banner">
          {error}
        </div>
      )}

      {communities.length === 0 ? (
        <p>No communities available right now.</p>
      ) : (
        <ul className="communities-list">
          {communities.map((community) => {
            const isApproved = community.membershipStatus === 'approved';
            const isJoining = joiningId === community.id;

            return (
              <li key={community.id} className="community-card">
                <div className="community-card-header">
                  <div>
                    <h3 className="community-title">{community.name}</h3>
                    <span className="community-code">Code: {community.code}</span>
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
                  <div className="locked-state">
                    Your join request was declined. Access to this community&apos;s services
                    is locked.
                  </div>
                )}

                {isApproved && (
                  <div className="unlocked-state">
                    Access granted — you are an approved member of this community.
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}