import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CommunitiesList from './components/CommunitiesList';
import NotificationsPanel from './components/NotificationsPanel';
import * as communitiesApi from './services/communitiesApi';
import * as notificationsApi from './services/notificationsApi';

vi.mock('./services/communitiesApi');
vi.mock('./services/notificationsApi');

const mockCommunities: communitiesApi.CommunityDto[] = [
  {
    id: 1,
    name: 'com_a',
    description: 'General community (a)',
    code: 'code_a',
    membershipStatus: 'none',
    membershipRole: null,
    createdAt: '2026-12-05T12:00:00.000Z',
  },
  {
    id: 2,
    name: 'com_b',
    description: 'General community (b)',
    code: 'code_b',
    membershipStatus: 'approved',
    membershipRole: 'member',
    createdAt: '2026-12-05T12:00:00.000Z',
  },
];

const mockNotifications: notificationsApi.NotificationDto[] = [
  {
    id: 10,
    userId: 1,
    membershipId: 4,
    type: 'join_decision',
    message: 'Your request to join com_a was approved.',
    isRead: false,
    createdAt: '2026-12-05T12:20:00.000Z',
  },
  {
    id: 11,
    userId: 1,
    membershipId: null,
    type: 'general',
    message: 'Welcome to Ah-Slap!',
    isRead: true,
    createdAt: '2026-12-05T11:00:00.000Z',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CommunitiesList (COM7)', () => {
  it('renders communities with status badges and locked state for unapproved communities', async () => {
    vi.mocked(communitiesApi.fetchCommunities).mockResolvedValue(mockCommunities);

    render(<CommunitiesList />);

    expect(await screen.findByText('com_a')).toBeInTheDocument();
    expect(screen.getByText('com_b')).toBeInTheDocument();
    expect(screen.getByText('Not Joined')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(
      screen.getByText(/Community services are locked until you join/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Access granted/i)).toBeInTheDocument();
  });

  it('transitions community to Pending approval and locked state on Join click', async () => {
    vi.mocked(communitiesApi.fetchCommunities).mockResolvedValue([mockCommunities[0]]);
    vi.mocked(communitiesApi.requestJoinCommunity).mockResolvedValue({
      id: 4,
      userId: 1,
      communityId: 1,
      role: 'member',
      status: 'pending',
      createdAt: '2026-12-05T12:15:00.000Z',
      updatedAt: '2026-12-05T12:15:00.000Z',
    });

    render(<CommunitiesList />);

    const joinBtn = await screen.findByRole('button', { name: /^join$/i });
    fireEvent.click(joinBtn);

    await waitFor(() => {
      expect(communitiesApi.requestJoinCommunity).toHaveBeenCalledWith(1);
    });

    expect(await screen.findByText('Pending approval')).toBeInTheDocument();
    expect(
      screen.getByText(/Your request is pending approval/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^join$/i })).not.toBeInTheDocument();
  });

  it('shows an error banner if join request fails (e.g. 409 duplicate)', async () => {
    vi.mocked(communitiesApi.fetchCommunities).mockResolvedValue([mockCommunities[0]]);
    vi.mocked(communitiesApi.requestJoinCommunity).mockRejectedValue(
      new Error('You have already requested to join this community.')
    );

    render(<CommunitiesList />);

    const joinBtn = await screen.findByRole('button', { name: /^join$/i });
    fireEvent.click(joinBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You have already requested to join this community.'
    );
  });

  it('separates approved member/admin communities into My Communities and filters Public Carpooling Communities by search', async () => {
    const adminCommunity: communitiesApi.CommunityDto = {
      id: 3,
      name: 'Technion Admin Group',
      description: 'Administered carpool group',
      code: 'ADMN-1234',
      membershipStatus: 'approved',
      membershipRole: 'admin',
      createdAt: '2026-12-06T12:00:00.000Z',
    };
    const anotherPublic: communitiesApi.CommunityDto = {
      id: 4,
      name: 'Tel Aviv Commuters',
      description: 'Morning rides from Tel Aviv',
      code: null,
      membershipStatus: 'none',
      membershipRole: null,
      createdAt: '2026-12-06T12:00:00.000Z',
    };

    vi.mocked(communitiesApi.fetchCommunities).mockResolvedValue([
      ...mockCommunities,
      adminCommunity,
      anotherPublic,
    ]);

    render(<CommunitiesList />);

    expect(await screen.findByText('com_b')).toBeInTheDocument();

    const mySection = screen.getByRole('region', { name: /my communities/i });
    const publicSection = screen.getByRole('region', {
      name: /public carpooling communities/i,
    });

    // My Communities contains approved member (com_b) and admin (Technion Admin Group), not unjoined communities
    expect(within(mySection).getByText('com_b')).toBeInTheDocument();
    expect(within(mySection).getByText('Technion Admin Group')).toBeInTheDocument();
    expect(within(mySection).queryByText('com_a')).not.toBeInTheDocument();
    expect(within(mySection).queryByText('Tel Aviv Commuters')).not.toBeInTheDocument();

    // Public Carpooling Communities contains unjoined communities and supports search filtering
    expect(within(publicSection).getByText('com_a')).toBeInTheDocument();
    expect(within(publicSection).getByText('Tel Aviv Commuters')).toBeInTheDocument();
    expect(within(publicSection).queryByText('com_b')).not.toBeInTheDocument();

    fireEvent.change(
      within(publicSection).getByLabelText(/search public communities/i),
      { target: { value: 'Tel Aviv' } }
    );

    expect(within(publicSection).getByText('Tel Aviv Commuters')).toBeInTheDocument();
    expect(within(publicSection).queryByText('com_a')).not.toBeInTheDocument();
  });
});

describe('NotificationsPanel', () => {
  it('displays unread count and updates it when marking a notification as read', async () => {
    vi.mocked(notificationsApi.fetchNotifications).mockResolvedValue(mockNotifications);
    vi.mocked(notificationsApi.markNotificationRead).mockResolvedValue({
      ...mockNotifications[0],
      isRead: true,
    });

    render(<NotificationsPanel />);

    expect(await screen.findByText('1 unread')).toBeInTheDocument();
    expect(
      screen.getByText('Your request to join com_a was approved.')
    ).toBeInTheDocument();

    const markBtn = screen.getByRole('button', { name: /mark as read/i });
    fireEvent.click(markBtn);

    await waitFor(() => {
      expect(notificationsApi.markNotificationRead).toHaveBeenCalledWith(10);
    });

    expect(await screen.findByText('0 unread')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /mark as read/i })
    ).not.toBeInTheDocument();
  });
});
