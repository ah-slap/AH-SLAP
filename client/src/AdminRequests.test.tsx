import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminRoute from './components/AdminRoute';
import AdminRequestsPage from './pages/AdminRequestsPage';
import DashboardPage from './pages/DashboardPage';
import * as adminApi from './services/adminApi';
import type { UserDto } from './services/api';

vi.mock('./services/adminApi', () => ({
  fetchPendingJoinRequests: vi.fn(),
  decideJoinRequest: vi.fn(),
}));

const regularUser: UserDto = {
  id: 1,
  fullName: 'Dana Cohen',
  email: 'dana@campus.technion.ac.il',
  phone: null,
  createdAt: '2026-01-01T10:00:00Z',
  role: 'user',
  adminCommunityIds: [],
};

const adminUser: UserDto = {
  id: 2,
  fullName: 'Alex Levi',
  email: 'alex@campus.technion.ac.il',
  phone: null,
  createdAt: '2026-01-01T10:00:00Z',
  role: 'admin',
  adminCommunityIds: [10],
};

const mockRequests: adminApi.PendingJoinRequest[] = [
  {
    id: 101,
    userId: 11,
    applicantName: 'Noa Mizrahi',
    applicantEmail: 'noa@campus.technion.ac.il',
    communityId: 10,
    communityName: 'Technion North Commuters',
    createdAt: '2026-02-01T08:00:00Z',
  },
  {
    id: 102,
    userId: 12,
    applicantName: 'Omer Katz',
    applicantEmail: 'omer@campus.technion.ac.il',
    communityId: 10,
    communityName: 'Haifa Hof HaCarmel',
    createdAt: '2026-02-01T09:00:00Z',
  },
];

describe('SEC1 AdminRoute & AdminRequestsPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  describe('Role Guards & Dashboard Navigation', () => {
    it('redirects unauthenticated users from /admin/requests to /login', () => {
      render(
        <MemoryRouter initialEntries={['/admin/requests']}>
          <Routes>
            <Route path="/login" element={<div>Login Page</div>} />
            <Route
              path="/admin/requests"
              element={
                <AdminRoute>
                  <AdminRequestsPage />
                </AdminRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      );

      expect(screen.getByText('Login Page')).toBeInTheDocument();
      expect(adminApi.fetchPendingJoinRequests).not.toHaveBeenCalled();
    });

    it('redirects regular users (role: "user") from /admin/requests to /dashboard', () => {
      sessionStorage.setItem('currentUser', JSON.stringify(regularUser));

      render(
        <MemoryRouter initialEntries={['/admin/requests']}>
          <Routes>
            <Route path="/dashboard" element={<div>Dashboard Page</div>} />
            <Route
              path="/admin/requests"
              element={
                <AdminRoute>
                  <AdminRequestsPage />
                </AdminRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      );

      expect(screen.getByText('Dashboard Page')).toBeInTheDocument();
      expect(adminApi.fetchPendingJoinRequests).not.toHaveBeenCalled();
    });

    it('hides the admin navigation button for regular users on DashboardPage', () => {
      sessionStorage.setItem('currentUser', JSON.stringify(regularUser));

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <DashboardPage />
        </MemoryRouter>
      );

      expect(
        screen.queryByRole('button', { name: /pending user join requests/i })
      ).not.toBeInTheDocument();
    });

    it('shows the admin navigation button for admins and navigates to /admin/requests', async () => {
      const user = userEvent.setup();
      sessionStorage.setItem('currentUser', JSON.stringify(adminUser));
      vi.mocked(adminApi.fetchPendingJoinRequests).mockResolvedValue([]);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route
              path="/admin/requests"
              element={
                <AdminRoute>
                  <AdminRequestsPage />
                </AdminRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      );

      const adminBtn = screen.getByRole('button', {
        name: /pending user join requests/i,
      });
      expect(adminBtn).toBeInTheDocument();

      await user.click(adminBtn);
      expect(
        await screen.findByRole('heading', { name: /pending user join requests/i })
      ).toBeInTheDocument();
    });
  });

  describe('AdminRequestsPage List & Filtering', () => {
    beforeEach(() => {
      sessionStorage.setItem('currentUser', JSON.stringify(adminUser));
    });

    it('renders pending applicants and filters live by name, email, and community', async () => {
      const user = userEvent.setup();
      vi.mocked(adminApi.fetchPendingJoinRequests).mockResolvedValue(mockRequests);

      render(
        <MemoryRouter initialEntries={['/admin/requests']}>
          <AdminRequestsPage />
        </MemoryRouter>
      );

      // Wait for both applicants to render
      expect(await screen.findByText('Noa Mizrahi')).toBeInTheDocument();
      expect(screen.getByText('Omer Katz')).toBeInTheDocument();

      const filterInput = screen.getByLabelText(
        /filter by applicant name, email, or community/i
      );

      // Filter by applicant name
      await user.type(filterInput, 'Noa');
      expect(screen.getByText('Noa Mizrahi')).toBeInTheDocument();
      expect(screen.queryByText('Omer Katz')).not.toBeInTheDocument();

      // Filter by email
      await user.clear(filterInput);
      await user.type(filterInput, 'omer@campus');
      expect(screen.queryByText('Noa Mizrahi')).not.toBeInTheDocument();
      expect(screen.getByText('Omer Katz')).toBeInTheDocument();

      // Filter by community
      await user.clear(filterInput);
      await user.type(filterInput, 'Technion North');
      expect(screen.getByText('Noa Mizrahi')).toBeInTheDocument();
      expect(screen.queryByText('Omer Katz')).not.toBeInTheDocument();

      // Non-matching query shows empty filter state
      await user.clear(filterInput);
      await user.type(filterInput, 'NonExistentApplicant');
      expect(screen.getByText(/no matching requests found/i)).toBeInTheDocument();
    });

    it('shows the empty-queue state when there are no pending requests', async () => {
      vi.mocked(adminApi.fetchPendingJoinRequests).mockResolvedValue([]);

      render(
        <MemoryRouter initialEntries={['/admin/requests']}>
          <AdminRequestsPage />
        </MemoryRouter>
      );

      expect(
        await screen.findByText(/no pending user join requests/i)
      ).toBeInTheDocument();
    });
  });

  describe('Approve & Decline Actions', () => {
    beforeEach(() => {
      sessionStorage.setItem('currentUser', JSON.stringify(adminUser));
    });

    it('approves a request, calls decideJoinRequest, and removes the row from the list', async () => {
      const user = userEvent.setup();
      vi.mocked(adminApi.fetchPendingJoinRequests).mockResolvedValue(mockRequests);
      vi.mocked(adminApi.decideJoinRequest).mockResolvedValue(undefined);

      render(
        <MemoryRouter initialEntries={['/admin/requests']}>
          <AdminRequestsPage />
        </MemoryRouter>
      );

      expect(await screen.findByText('Noa Mizrahi')).toBeInTheDocument();

      const approveButtons = screen.getAllByRole('button', { name: /^approve$/i });
      await user.click(approveButtons[0]);

      expect(adminApi.decideJoinRequest).toHaveBeenCalledWith(101, 'approved');
      await waitFor(() => {
        expect(screen.queryByText('Noa Mizrahi')).not.toBeInTheDocument();
      });
      expect(screen.getByText('Omer Katz')).toBeInTheDocument();
    });

    it('declines a request, calls decideJoinRequest, and shows empty state when last row is removed', async () => {
      const user = userEvent.setup();
      vi.mocked(adminApi.fetchPendingJoinRequests).mockResolvedValue([mockRequests[0]]);
      vi.mocked(adminApi.decideJoinRequest).mockResolvedValue(undefined);

      render(
        <MemoryRouter initialEntries={['/admin/requests']}>
          <AdminRequestsPage />
        </MemoryRouter>
      );

      expect(await screen.findByText('Noa Mizrahi')).toBeInTheDocument();

      const declineButton = screen.getByRole('button', { name: /^decline$/i });
      await user.click(declineButton);

      expect(adminApi.decideJoinRequest).toHaveBeenCalledWith(101, 'declined');
      expect(
        await screen.findByText(/no pending user join requests/i)
      ).toBeInTheDocument();
    });

    it('displays an error banner and keeps the row when Approve/Decline fails', async () => {
      const user = userEvent.setup();
      vi.mocked(adminApi.fetchPendingJoinRequests).mockResolvedValue([mockRequests[0]]);
      vi.mocked(adminApi.decideJoinRequest).mockRejectedValue(
        new Error('Not authorized for this community')
      );

      render(
        <MemoryRouter initialEntries={['/admin/requests']}>
          <AdminRequestsPage />
        </MemoryRouter>
      );

      expect(await screen.findByText('Noa Mizrahi')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /^approve$/i }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Not authorized for this community');
      expect(screen.getByText('Noa Mizrahi')).toBeInTheDocument();
    });
  });
});