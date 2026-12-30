import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from './App';
import RideFeed from './components/RideFeed';
import ContactShareModal from './components/ContactShareModal';
import RidePassengersModal from './components/RidePassengersModal';
import * as ridesApi from './services/ridesReadAndContactApi';
import type { CommunityDto } from './services/communitiesApi';
import type { RidePostDto } from './services/ridesReadAndContactApi';

vi.mock('./services/ridesReadAndContactApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/ridesReadAndContactApi')>();
  return {
    ...actual,
    fetchCommunityDetails: vi.fn(),
    fetchCommunityRides: vi.fn(),
    fetchRideById: vi.fn(),
    respondToRide: vi.fn(),
    cancelRideResponse: vi.fn(),
    cancelRidePost: vi.fn(),
    fetchRidePassengers: vi.fn(),
    decideRidePassenger: vi.fn(),
    removeRidePassenger: vi.fn(),
    fetchRideContact: vi.fn(),
  };
});

const mockUser = {
  id: 2,
  fullName: 'Test Student',
  email: 'test@campus.technion.ac.il',
  phone: '050-0000000',
  role: 'user' as const,
  createdAt: '2026-12-01T00:00:00.000Z',
};

const mockCommunity: CommunityDto = {
  id: 1,
  name: 'com_a',
  description: 'Technion Haifa carpool community',
  code: 'code_a',
  membershipStatus: 'approved',
  membershipRole: 'member',
  createdAt: '2026-12-05T12:00:00.000Z',
};

const openOfferRide: RidePostDto = {
  id: 10,
  communityId: 1,
  authorId: 5,
  authorName: 'Dana Driver',
  postType: 'offer',
  origin: 'Technion Gate',
  destination: 'Tel Aviv Arlozorov',
  departureTime: '2026-12-30T08:00:00.000Z',
  seatsTotal: 3,
  seatsAvailable: 2,
  status: 'open',
  notes: 'Leaving right on time',
  createdAt: '2026-12-28T10:00:00.000Z',
  isAuthor: false,
  hasResponded: false,
};

const authorRequestRide: RidePostDto = {
  id: 11,
  communityId: 1,
  authorId: 2,
  authorName: 'Test Student',
  postType: 'request',
  origin: 'Haifa Hof HaCarmel',
  destination: 'Technion',
  departureTime: '2026-12-30T09:30:00.000Z',
  seatsTotal: 1,
  seatsAvailable: 1,
  status: 'open',
  notes: null,
  createdAt: '2026-12-28T11:00:00.000Z',
  isAuthor: true,
  hasResponded: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CommunityPage routing & RBAC guard', () => {
  it('redirects to /login when sessionStorage has no currentUser', () => {
    render(
      <MemoryRouter initialEntries={['/communities/1']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: /log in/i })).toBeInTheDocument();
  });

  it('shows access-denied banner on 403 and hides the ride feed', async () => {
    sessionStorage.setItem('currentUser', JSON.stringify(mockUser));
    sessionStorage.setItem('authToken', 'fake-jwt');
    vi.mocked(ridesApi.fetchCommunityDetails).mockRejectedValue(
      new ridesApi.ApiError(
        'Access denied. You must be an approved member of this community.',
        403
      )
    );

    render(
      <MemoryRouter initialEntries={['/communities/1']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/access denied/i);
    expect(screen.queryByText(/community ride feed/i)).not.toBeInTheDocument();
  });

  it('loads community header and rides for an approved member without displaying the access code', async () => {
    sessionStorage.setItem('currentUser', JSON.stringify(mockUser));
    sessionStorage.setItem('authToken', 'fake-jwt');
    vi.mocked(ridesApi.fetchCommunityDetails).mockResolvedValue({
      ...mockCommunity,
      code: null,
    });
    vi.mocked(ridesApi.fetchCommunityRides).mockResolvedValue([openOfferRide]);

    render(
      <MemoryRouter initialEntries={['/communities/1']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'com_a' })).toBeInTheDocument();
    expect(screen.getByText('Approved Member')).toBeInTheDocument();
    expect(screen.queryByText(/access code/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/code_a/i)).not.toBeInTheDocument();
    expect(await screen.findByText(/Technion Gate/i)).toBeInTheDocument();
    expect(ridesApi.fetchCommunityRides).toHaveBeenCalledWith(1, {});
  });

  it('displays the access code on the community page for community admins', async () => {
    sessionStorage.setItem('currentUser', JSON.stringify(mockUser));
    sessionStorage.setItem('authToken', 'fake-jwt');
    vi.mocked(ridesApi.fetchCommunityDetails).mockResolvedValue({
      ...mockCommunity,
      membershipRole: 'admin',
      code: 'ABCD-1234',
    });
    vi.mocked(ridesApi.fetchCommunityRides).mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/communities/1']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'com_a' })).toBeInTheDocument();
    expect(screen.getByText('Community Admin')).toBeInTheDocument();
    expect(screen.getByText(/Access Code: ABCD-1234/i)).toBeInTheDocument();
  });

  it('opens the Post a Ride popup modal when clicking Post a Ride and closes on Cancel', async () => {
    sessionStorage.setItem('currentUser', JSON.stringify(mockUser));
    sessionStorage.setItem('authToken', 'fake-jwt');
    vi.mocked(ridesApi.fetchCommunityDetails).mockResolvedValue({
      ...mockCommunity,
      code: null,
    });
    vi.mocked(ridesApi.fetchCommunityRides).mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/communities/1']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'com_a' })).toBeInTheDocument();
    // Ride post form should not be rendered until the user clicks "Post a Ride"
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^post a ride$/i }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(screen.getByLabelText(/request a ride/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/offer a ride/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('RideFeed filtering, respond, and cancel actions', () => {
  it('omits type when "All Rides" is selected and sends origin, destination, username, and ISO-8601 from/to', () => {
    const onFilterChange = vi.fn();

    render(
      <RideFeed
        communityId={1}
        rides={[openOfferRide]}
        loading={false}
        error={null}
        onFilterChange={onFilterChange}
        onRideUpdated={vi.fn()}
        onRideRemoved={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText(/search origin/i), {
      target: { value: '  Technion  ' },
    });
    fireEvent.change(screen.getByLabelText(/search destination/i), {
      target: { value: '  Tel Aviv  ' },
    });
    fireEvent.change(screen.getByLabelText(/search by username/i), {
      target: { value: '  Dana  ' },
    });
    fireEvent.change(screen.getByLabelText(/departure from/i), {
      target: { value: '2026-12-30T07:00' },
    });
    fireEvent.change(screen.getByLabelText(/departure to/i), {
      target: { value: '2026-12-30T10:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));

    expect(onFilterChange).toHaveBeenCalledTimes(1);
    const passed = onFilterChange.mock.calls[0][0] as ridesApi.RideFeedFilters;
    expect(passed.type).toBeUndefined();
    expect(passed.origin).toBe('Technion');
    expect(passed.destination).toBe('Tel Aviv');
    expect(passed.username).toBe('Dana');
    expect(passed.from).toBe(new Date('2026-12-30T07:00').toISOString());
    expect(passed.to).toBe(new Date('2026-12-30T10:00').toISOString());

    // Clear filters resets all inputs and calls onFilterChange({})
    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    expect(onFilterChange).toHaveBeenLastCalledWith({});
    expect(screen.getByLabelText(/search origin/i)).toHaveValue('');
    expect(screen.getByLabelText(/search destination/i)).toHaveValue('');
    expect(screen.getByLabelText(/search by username/i)).toHaveValue('');
  });

  it('sends type="offer" when Ride Offers filter is chosen and rejects from > to client-side', () => {
    const onFilterChange = vi.fn();

    render(
      <RideFeed
        communityId={1}
        rides={[openOfferRide]}
        loading={false}
        error={null}
        onFilterChange={onFilterChange}
        onRideUpdated={vi.fn()}
        onRideRemoved={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText(/filter by ride type/i), {
      target: { value: 'offer' },
    });
    fireEvent.change(screen.getByLabelText(/departure from/i), {
      target: { value: '2026-12-30T12:00' },
    });
    fireEvent.change(screen.getByLabelText(/departure to/i), {
      target: { value: '2026-12-30T08:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/must be before/i);
    expect(onFilterChange).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/departure to/i), {
      target: { value: '2026-12-30T15:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));

    expect(onFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'offer' })
    );
  });

  it('requests a seat via respondToRide and updates the ride with pending myResponseStatus', async () => {
    const onRideUpdated = vi.fn();
    vi.mocked(ridesApi.respondToRide).mockResolvedValue({
      id: 99,
      postId: 10,
      responderId: 2,
      status: 'pending',
      createdAt: '2026-12-28T12:00:00.000Z',
      seatsAvailable: 2,
      postStatus: 'open',
    });

    render(
      <RideFeed
        communityId={1}
        rides={[openOfferRide]}
        loading={false}
        error={null}
        onFilterChange={vi.fn()}
        onRideUpdated={onRideUpdated}
        onRideRemoved={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /request seat/i }));

    await waitFor(() => {
      expect(ridesApi.respondToRide).toHaveBeenCalledWith(1, 10);
    });
    expect(onRideUpdated).toHaveBeenCalledWith({
      ...openOfferRide,
      hasResponded: false,
      myResponseStatus: 'pending',
      seatsAvailable: 2,
      status: 'open',
    });
  });

  it('cancels a response via cancelRideResponse and cancels an authored post via cancelRidePost', async () => {
    const onRideUpdated = vi.fn();
    const onRideRemoved = vi.fn();
    const respondedOffer: RidePostDto = {
      ...openOfferRide,
      hasResponded: true,
      myResponseStatus: 'accepted',
      seatsAvailable: 1,
    };

    vi.mocked(ridesApi.cancelRideResponse).mockResolvedValue({
      id: 99,
      postId: 10,
      responderId: 2,
      status: 'cancelled',
      createdAt: '2026-12-28T12:00:00.000Z',
      seatsAvailable: 2,
      postStatus: 'open',
    });
    vi.mocked(ridesApi.cancelRidePost).mockResolvedValue({
      ...authorRequestRide,
      status: 'cancelled',
    });

    render(
      <RideFeed
        communityId={1}
        rides={[respondedOffer, authorRequestRide]}
        loading={false}
        error={null}
        onFilterChange={vi.fn()}
        onRideUpdated={onRideUpdated}
        onRideRemoved={onRideRemoved}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /cancel response/i }));
    await waitFor(() => {
      expect(ridesApi.cancelRideResponse).toHaveBeenCalledWith(1, 10);
    });
    expect(onRideUpdated).toHaveBeenCalledWith({
      ...respondedOffer,
      hasResponded: false,
      myResponseStatus: 'cancelled',
      seatsAvailable: 2,
      status: 'open',
    });

    fireEvent.click(screen.getByRole('button', { name: /cancel post/i }));
    await waitFor(() => {
      expect(ridesApi.cancelRidePost).toHaveBeenCalledWith(1, 11);
    });
    expect(onRideRemoved).toHaveBeenCalledWith(11);
  });

  it('displays an error banner if respondToRide fails (e.g. 409 ride full)', async () => {
    vi.mocked(ridesApi.respondToRide).mockRejectedValue(
      new ridesApi.ApiError('This ride post is no longer available.', 409)
    );

    render(
      <RideFeed
        communityId={1}
        rides={[openOfferRide]}
        loading={false}
        error={null}
        onFilterChange={vi.fn()}
        onRideUpdated={vi.fn()}
        onRideRemoved={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /request seat/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This ride post is no longer available.'
    );
  });

  it('shows Pending Approval state and hides View Contact Info while a seat request is pending', () => {
    const pendingOffer: RidePostDto = {
      ...openOfferRide,
      hasResponded: false,
      myResponseStatus: 'pending',
    };

    render(
      <RideFeed
        communityId={1}
        rides={[pendingOffer]}
        loading={false}
        error={null}
        onFilterChange={vi.fn()}
        onRideUpdated={vi.fn()}
        onRideRemoved={vi.fn()}
      />
    );

    expect(screen.getByText('Pending Approval')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cancel request/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /view contact info/i })).not.toBeInTheDocument();
  });

  it('renders ride offers and requests inside a bounded scrollable feed container', () => {
    render(
      <RideFeed
        communityId={1}
        rides={[openOfferRide, authorRequestRide]}
        loading={false}
        error={null}
        onFilterChange={vi.fn()}
        onRideUpdated={vi.fn()}
        onRideRemoved={vi.fn()}
      />
    );

    const scrollContainer = screen.getByTestId('ride-feed-scroll');
    expect(scrollContainer).toHaveClass('ride-feed-scroll');
    expect(scrollContainer).toHaveTextContent('Technion Gate');
    expect(scrollContainer).toHaveTextContent('Haifa Hof HaCarmel');
  });
});

describe('RidePassengersModal (Provider Approval, List & Remove)', () => {
  const providerOffer: RidePostDto = {
    ...openOfferRide,
    authorId: 2,
    authorName: 'Test Student',
    isAuthor: true,
    pendingCount: 1,
    acceptedCount: 1,
    seatsTotal: 3,
    seatsAvailable: 2,
  };

  it('lists pending and accepted passengers, approves pending requests, and removes accepted passengers', async () => {
    const onRideUpdated = vi.fn();

    vi.mocked(ridesApi.fetchRidePassengers).mockResolvedValue({
      postId: 10,
      seatsTotal: 3,
      seatsAvailable: 2,
      postStatus: 'open',
      passengers: [
        {
          id: 50,
          postId: 10,
          responderId: 7,
          fullName: 'Pending Passenger',
          status: 'pending',
          createdAt: '2026-12-28T11:00:00.000Z',
        },
        {
          id: 51,
          postId: 10,
          responderId: 8,
          fullName: 'Accepted Passenger',
          status: 'accepted',
          createdAt: '2026-12-28T10:00:00.000Z',
        },
      ],
    });

    vi.mocked(ridesApi.decideRidePassenger).mockResolvedValue({
      id: 50,
      postId: 10,
      responderId: 7,
      status: 'accepted',
      createdAt: '2026-12-28T11:00:00.000Z',
      seatsAvailable: 1,
      postStatus: 'open',
      pendingCount: 0,
      acceptedCount: 2,
    });

    vi.mocked(ridesApi.removeRidePassenger).mockResolvedValue({
      id: 51,
      postId: 10,
      responderId: 8,
      status: 'removed',
      createdAt: '2026-12-28T10:00:00.000Z',
      seatsAvailable: 2,
      postStatus: 'open',
      pendingCount: 0,
      acceptedCount: 1,
    });

    render(
      <RidePassengersModal
        communityId={1}
        post={providerOffer}
        onRideUpdated={onRideUpdated}
        onClose={vi.fn()}
      />
    );

    expect(await screen.findByText('Pending Passenger')).toBeInTheDocument();
    expect(screen.getByText('Accepted Passenger')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^approve$/i }));
    await waitFor(() => {
      expect(ridesApi.decideRidePassenger).toHaveBeenCalledWith(1, 10, 50, 'approve');
    });
    expect(onRideUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        seatsAvailable: 1,
        pendingCount: 0,
        acceptedCount: 2,
      })
    );

    const removeButtons = await screen.findAllByRole('button', { name: /^remove$/i });
    fireEvent.click(removeButtons[1]);
    await waitFor(() => {
      expect(ridesApi.removeRidePassenger).toHaveBeenCalledWith(1, 10, 51);
    });
    expect(onRideUpdated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        seatsAvailable: 2,
        acceptedCount: 1,
      })
    );
  });
});

describe('ContactShareModal (US 11 — Exclusive Contact Sharing)', () => {
  it('shows author contact details with mailto, tel, and WhatsApp links for a matched responder', async () => {
    vi.mocked(ridesApi.fetchRideContact).mockResolvedValue({
      postId: 10,
      author: {
        id: 5,
        fullName: 'Dana Driver',
        email: 'dana@campus.technion.ac.il',
        phone: '050-1234567',
      },
      responders: [
        {
          id: 2,
          fullName: 'Test Student',
          email: 'test@campus.technion.ac.il',
          phone: '050-0000000',
        },
      ],
    });

    render(
      <ContactShareModal
        communityId={1}
        post={{ ...openOfferRide, hasResponded: true }}
        onClose={vi.fn()}
      />
    );

    expect(await screen.findByText('Dana Driver')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Email' })).toHaveAttribute(
      'href',
      'mailto:dana@campus.technion.ac.il'
    );
    expect(screen.getByRole('link', { name: 'Call' })).toHaveAttribute(
      'href',
      'tel:050-1234567'
    );
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
      'href',
      'https://wa.me/972501234567'
    );
  });

  it('shows a clean empty state when post author has 0 responders (200 responders: [])', async () => {
    vi.mocked(ridesApi.fetchRideContact).mockResolvedValue({
      postId: 11,
      author: {
        id: 2,
        fullName: 'Test Student',
        email: 'test@campus.technion.ac.il',
        phone: '050-0000000',
      },
      responders: [],
    });

    render(
      <ContactShareModal
        communityId={1}
        post={authorRequestRide}
        onClose={vi.fn()}
      />
    );

    expect(
      await screen.findByText(/no one has responded to this ride yet/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows "No phone provided" when a matched participant has phone: null', async () => {
    vi.mocked(ridesApi.fetchRideContact).mockResolvedValue({
      postId: 11,
      author: {
        id: 2,
        fullName: 'Test Student',
        email: 'test@campus.technion.ac.il',
        phone: '050-0000000',
      },
      responders: [
        {
          id: 9,
          fullName: 'Noa Responder',
          email: 'noa@campus.technion.ac.il',
          phone: null,
        },
      ],
    });

    render(
      <ContactShareModal
        communityId={1}
        post={authorRequestRide}
        onClose={vi.fn()}
      />
    );

    expect(await screen.findByText('Noa Responder')).toBeInTheDocument();
    expect(screen.getByText(/no phone provided/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Call' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'WhatsApp' })).not.toBeInTheDocument();
  });

  it('shows error banner on 409 cancelled post or 403 forbidden', async () => {
    vi.mocked(ridesApi.fetchRideContact).mockRejectedValue(
      new ridesApi.ApiError('This ride post has been cancelled.', 409)
    );

    render(
      <ContactShareModal
        communityId={1}
        post={authorRequestRide}
        onClose={vi.fn()}
      />
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This ride post has been cancelled.'
    );
  });
});
