import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CommunitiesList from './components/CommunitiesList';
import CreateCommunityModal from './components/CreateCommunityModal';
import CreateRideForm from './components/CreateRideForm';
import DashboardPage from './pages/DashboardPage';
import type { UserDto } from './services/api';
import type { CommunityDto } from './services/communitiesApi';
import type { RidePostDto } from './services/ridesCreateApi';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const regularUser: UserDto = {
  id: 5,
  fullName: 'Dana Cohen',
  email: 'dana@campus.technion.ac.il',
  phone: '0501234567',
  createdAt: '2026-12-01T08:00:00.000Z',
  role: 'user',
  adminCommunityIds: [],
};

const adminUser: UserDto = {
  ...regularUser,
  role: 'admin',
  adminCommunityIds: [2],
};

const declinedCommunity: CommunityDto = {
  id: 1,
  name: 'Technion North',
  description: 'Morning rides from Krayot',
  code: 'TECH-N',
  membershipStatus: 'declined',
  membershipRole: null,
  createdAt: '2026-12-05T12:00:00.000Z',
};

const approvedCommunity: CommunityDto = {
  id: 2,
  name: 'Haifa Hof HaCarmel',
  description: 'Daily commute from Hof HaCarmel',
  code: 'HHC-1',
  membershipStatus: 'approved',
  membershipRole: 'admin',
  createdAt: '2026-12-05T12:00:00.000Z',
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('authToken', 'test-jwt-token');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('D1.1 & D1.2 — CommunitiesList Reapply, Enter Community & Leave', () => {
  it('shows Reapply button on declined community card and transitions to Pending approval (#89)', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([declinedCommunity]))
      .mockResolvedValueOnce(
        jsonResponse({
          id: 42,
          userId: 5,
          communityId: 1,
          role: 'member',
          status: 'pending',
          createdAt: '2026-12-10T10:00:00.000Z',
          updatedAt: '2026-12-10T10:05:00.000Z',
        })
      );

    render(
      <MemoryRouter>
        <CommunitiesList />
      </MemoryRouter>
    );

    expect(await screen.findByText('Technion North')).toBeInTheDocument();
    const reapplyBtn = screen.getByRole('button', { name: /^reapply$/i });
    fireEvent.click(reapplyBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/communities/1/join',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-jwt-token',
          }),
        })
      );
    });

    expect(await screen.findByText('Pending approval')).toBeInTheDocument();
    expect(
      screen.getByText(/your request is pending approval/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^reapply$/i })
    ).not.toBeInTheDocument();
  });

  it('shows Enter Community link and allows leaving an approved community', async () => {
    sessionStorage.setItem('currentUser', JSON.stringify(adminUser));
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/notifications') {
        return Promise.resolve(jsonResponse([]));
      }
      if (url === '/api/communities' && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(jsonResponse([approvedCommunity]));
      }
      if (url === '/api/communities/2/membership' && init?.method === 'DELETE') {
        return Promise.resolve(
          jsonResponse({
            message: 'Left community',
            role: 'user',
            adminCommunityIds: [],
          })
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <DashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Haifa Hof HaCarmel')).toBeInTheDocument();

    const enterLink = screen.getByRole('link', { name: /enter community/i });
    expect(enterLink).toHaveAttribute('href', '/communities/2');

    // Admin button is initially visible
    expect(
      screen.getByRole('button', { name: /pending user join requests/i })
    ).toBeInTheDocument();

    // Trigger leave + confirmation
    fireEvent.click(screen.getByRole('button', { name: /^leave$/i }));
    expect(screen.getByText(/leave this community\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /confirm leave/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/communities/2/membership',
        expect.objectContaining({
          method: 'DELETE',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-jwt-token',
          }),
        })
      );
    });

    expect(await screen.findByText('Not Joined')).toBeInTheDocument();
    const updatedUser = JSON.parse(
      sessionStorage.getItem('currentUser') || '{}'
    ) as UserDto;
    expect(updatedUser.role).toBe('user');
    expect(updatedUser.adminCommunityIds).toEqual([]);
    expect(
      screen.queryByRole('button', { name: /pending user join requests/i })
    ).not.toBeInTheDocument();
  });

  it('displays error banner when leaving fails with 409 sole remaining admin', async () => {
    sessionStorage.setItem('currentUser', JSON.stringify(adminUser));
    fetchMock
      .mockResolvedValueOnce(jsonResponse([approvedCommunity]))
      .mockResolvedValueOnce(
        jsonResponse(
          { error: 'You are the sole remaining approved admin of this community.' },
          409
        )
      );

    render(
      <MemoryRouter>
        <CommunitiesList />
      </MemoryRouter>
    );

    expect(await screen.findByText('Haifa Hof HaCarmel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^leave$/i }));
    fireEvent.click(screen.getByRole('button', { name: /confirm leave/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You are the sole remaining approved admin of this community.'
    );
    // Card remains approved
    expect(screen.getByText('Approved (Admin)')).toBeInTheDocument();
  });
});

describe('D1.2 — CreateCommunityModal & Dashboard Admin Upgrade', () => {
  it('validates required name field before submitting and does not render a manual code input', async () => {
    const onClose = vi.fn();
    const onCreated = vi.fn();

    render(
      <CreateCommunityModal isOpen onClose={onClose} onCreated={onCreated} />
    );

    expect(screen.queryByLabelText(/^code$/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^create community$/i }));

    expect(await screen.findByText('Community name is required')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('submits POST /api/communities, appends community, updates sessionStorage to admin, and shows admin button on Dashboard', async () => {
    sessionStorage.setItem('currentUser', JSON.stringify(regularUser));
    const createdCommunity: CommunityDto = {
      id: 9,
      name: 'Tel Aviv Express',
      description: 'Weekday carpool from TLV to Technion',
      code: 'TLV-EXP',
      membershipStatus: 'approved',
      membershipRole: 'admin',
      createdAt: '2026-12-24T19:00:00.000Z',
    };

    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/notifications') {
        return Promise.resolve(jsonResponse([]));
      }
      if (url === '/api/communities' && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(jsonResponse([]));
      }
      if (url === '/api/communities' && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              community: createdCommunity,
              role: 'admin',
              adminCommunityIds: [9],
            },
            201
          )
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <DashboardPage />
      </MemoryRouter>
    );

    expect(
      await screen.findByText(/no communities available right now/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /pending user join requests/i })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^create community$/i }));

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^name$/i), {
      target: { value: '  Tel Aviv Express  ' },
    });
    fireEvent.change(within(dialog).getByLabelText(/description/i), {
      target: { value: 'Weekday carpool from TLV to Technion' },
    });

    fireEvent.click(
      within(dialog).getByRole('button', { name: /^create community$/i })
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/communities',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            Authorization: 'Bearer test-jwt-token',
          }),
          body: JSON.stringify({
            name: 'Tel Aviv Express',
            description: 'Weekday carpool from TLV to Technion',
          }),
        })
      );
    });

    expect(await screen.findByText('Tel Aviv Express')).toBeInTheDocument();
    expect(screen.getByText('Approved (Admin)')).toBeInTheDocument();
    expect(screen.queryByText(/TLV-EXP/i)).not.toBeInTheDocument();

    // sessionStorage updated immediately without re-login
    const updatedUser = JSON.parse(
      sessionStorage.getItem('currentUser') || '{}'
    ) as UserDto;
    expect(updatedUser.role).toBe('admin');
    expect(updatedUser.adminCommunityIds).toContain(9);

    expect(
      screen.getByRole('button', { name: /pending user join requests/i })
    ).toBeInTheDocument();
  });

  it('shows error banner on 409 duplicate name', async () => {
    const onClose = vi.fn();
    const onCreated = vi.fn();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: 'A community with this name already exists.' }, 409)
    );

    render(
      <CreateCommunityModal isOpen onClose={onClose} onCreated={onCreated} />
    );

    fireEvent.change(screen.getByLabelText(/^name$/i), {
      target: { value: 'Duplicate Name' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^create community$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A community with this name already exists.'
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe('D1.3 — CreateRideForm (US 7 & US 8)', () => {
  it('validates empty fields, past departure time, and invalid seats', async () => {
    const onRideCreated = vi.fn();
    render(<CreateRideForm communityId={7} onRideCreated={onRideCreated} />);

    // Submit empty form
    fireEvent.click(screen.getByRole('button', { name: /post ride/i }));
    expect(await screen.findByText('Origin is required')).toBeInTheDocument();
    expect(screen.getByText('Destination is required')).toBeInTheDocument();
    expect(screen.getByText('Departure time is required')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    // Past departure date and 0 seats
    fireEvent.change(screen.getByLabelText(/^origin$/i), {
      target: { value: 'Haifa' },
    });
    fireEvent.change(screen.getByLabelText(/^destination$/i), {
      target: { value: 'Technion' },
    });
    fireEvent.change(screen.getByLabelText(/departure time/i), {
      target: { value: '2020-01-01T08:00' },
    });
    fireEvent.change(screen.getByLabelText(/seats/i), {
      target: { value: '0' },
    });

    fireEvent.click(screen.getByRole('button', { name: /post ride/i }));

    expect(
      await screen.findByText('Departure time must be in the future')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Seats must be a whole number of at least 1')
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onRideCreated).not.toHaveBeenCalled();
  });

  it('converts departureTime to ISO-8601, submits both offer and request posts, clears form, and calls onRideCreated', async () => {
    const futureLocal = '2027-06-15T08:30';
    const expectedIso = new Date(futureLocal).toISOString();

    const createdOffer: RidePostDto = {
      id: 101,
      communityId: 7,
      authorId: 5,
      authorName: 'Dana Cohen',
      postType: 'offer',
      origin: 'Hof HaCarmel',
      destination: 'Technion Taub',
      departureTime: expectedIso,
      seatsTotal: 3,
      seatsAvailable: 3,
      status: 'open',
      notes: 'AC on, trunk space',
      createdAt: '2026-12-24T19:30:00.000Z',
      isAuthor: true,
      hasResponded: false,
    };

    const createdRequest: RidePostDto = {
      id: 102,
      communityId: 7,
      authorId: 5,
      authorName: 'Dana Cohen',
      postType: 'request',
      origin: 'Ziv Center',
      destination: 'Matam',
      departureTime: expectedIso,
      seatsTotal: 1,
      seatsAvailable: 1,
      status: 'open',
      notes: null,
      createdAt: '2026-12-24T19:35:00.000Z',
      isAuthor: true,
      hasResponded: false,
    };

    fetchMock
      .mockResolvedValueOnce(jsonResponse(createdOffer, 201))
      .mockResolvedValueOnce(jsonResponse(createdRequest, 201));

    const onRideCreated = vi.fn();
    render(<CreateRideForm communityId={7} onRideCreated={onRideCreated} />);

    // 1. Submit an 'offer'
    fireEvent.click(screen.getByLabelText(/offer a ride/i));
    fireEvent.change(screen.getByLabelText(/^origin$/i), {
      target: { value: 'Hof HaCarmel' },
    });
    fireEvent.change(screen.getByLabelText(/^destination$/i), {
      target: { value: 'Technion Taub' },
    });
    fireEvent.change(screen.getByLabelText(/departure time/i), {
      target: { value: futureLocal },
    });
    fireEvent.change(screen.getByLabelText(/seats/i), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText(/notes/i), {
      target: { value: 'AC on, trunk space' },
    });

    fireEvent.click(screen.getByRole('button', { name: /post ride offer/i }));

    await waitFor(() => {
      expect(onRideCreated).toHaveBeenCalledWith(createdOffer);
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/communities/7/rides',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-jwt-token',
        }),
        body: JSON.stringify({
          postType: 'offer',
          origin: 'Hof HaCarmel',
          destination: 'Technion Taub',
          departureTime: expectedIso,
          seatsTotal: 3,
          notes: 'AC on, trunk space',
        }),
      })
    );

    // Form cleared after successful submission
    expect(screen.getByLabelText(/^origin$/i)).toHaveValue('');
    expect(screen.getByLabelText(/^destination$/i)).toHaveValue('');
    expect(screen.getByLabelText(/departure time/i)).toHaveValue('');
    expect(screen.getByLabelText(/seats/i)).toHaveValue(1);
    expect(screen.getByLabelText(/notes/i)).toHaveValue('');

    // 2. Switch to 'request' and submit
    fireEvent.click(screen.getByLabelText(/request a ride/i));
    fireEvent.change(screen.getByLabelText(/^origin$/i), {
      target: { value: 'Ziv Center' },
    });
    fireEvent.change(screen.getByLabelText(/^destination$/i), {
      target: { value: 'Matam' },
    });
    fireEvent.change(screen.getByLabelText(/departure time/i), {
      target: { value: futureLocal },
    });
    fireEvent.change(screen.getByLabelText(/seats/i), {
      target: { value: '1' },
    });

    fireEvent.click(screen.getByRole('button', { name: /post ride request/i }));

    await waitFor(() => {
      expect(onRideCreated).toHaveBeenCalledWith(createdRequest);
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/communities/7/rides',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          postType: 'request',
          origin: 'Ziv Center',
          destination: 'Matam',
          departureTime: expectedIso,
          seatsTotal: 1,
        }),
      })
    );
  });

  it('shows an error banner when ride creation fails on the server', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: 'Only approved members can post rides.' }, 403)
    );

    const onRideCreated = vi.fn();
    render(<CreateRideForm communityId={7} onRideCreated={onRideCreated} />);

    fireEvent.change(screen.getByLabelText(/^origin$/i), {
      target: { value: 'Haifa' },
    });
    fireEvent.change(screen.getByLabelText(/^destination$/i), {
      target: { value: 'Technion' },
    });
    fireEvent.change(screen.getByLabelText(/departure time/i), {
      target: { value: '2027-06-15T08:30' },
    });

    fireEvent.click(screen.getByRole('button', { name: /post ride/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Only approved members can post rides.'
    );
    expect(onRideCreated).not.toHaveBeenCalled();
  });

  it('does not render when isOpen is false and calls onClose after creating a ride', async () => {
    const onRideCreated = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <CreateRideForm
        communityId={7}
        isOpen={false}
        onClose={onClose}
        onRideCreated={onRideCreated}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const futureLocal = '2027-06-15T08:30';
    const createdOffer: RidePostDto = {
      id: 105,
      communityId: 7,
      authorId: 5,
      authorName: 'Dana Cohen',
      postType: 'offer',
      origin: 'Haifa',
      destination: 'Technion',
      departureTime: new Date(futureLocal).toISOString(),
      seatsTotal: 2,
      seatsAvailable: 2,
      status: 'open',
      notes: null,
      createdAt: '2026-12-24T19:30:00.000Z',
      isAuthor: true,
      hasResponded: false,
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(createdOffer, 201));

    rerender(
      <CreateRideForm
        communityId={7}
        isOpen
        onClose={onClose}
        onRideCreated={onRideCreated}
      />
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^origin$/i), {
      target: { value: 'Haifa' },
    });
    fireEvent.change(screen.getByLabelText(/^destination$/i), {
      target: { value: 'Technion' },
    });
    fireEvent.change(screen.getByLabelText(/departure time/i), {
      target: { value: futureLocal },
    });
    fireEvent.click(screen.getByRole('button', { name: /post ride offer/i }));

    await waitFor(() => {
      expect(onRideCreated).toHaveBeenCalledWith(createdOffer);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
