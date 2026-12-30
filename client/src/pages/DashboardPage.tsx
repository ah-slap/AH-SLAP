import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { UserDto } from '../services/api';
import CommunitiesList from '../components/CommunitiesList';
import NotificationsPanel from '../components/NotificationsPanel';

function readStoredUser(): UserDto | null {
  const raw = sessionStorage.getItem('currentUser');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserDto;
  } catch {
    return null;
  }
}

export default function DashboardPage() {
  const navigate = useNavigate();

  const [user, setUser] = useState<UserDto | null>(readStoredUser);
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const handleUserUpdated = (updatedUser: UserDto | null) => {
    if (updatedUser) {
      setUser(updatedUser);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem('currentUser');
    sessionStorage.removeItem('authToken');
    navigate('/login');
  };

  return (
    <main className="auth-container">
      <div className="auth-card dashboard-card">
        <h1>{`Welcome, ${user.fullName}!`}</h1>
        <p>Ah-Slap! — Communities Dashboard</p>

        {user.role === 'admin' && (
          <div style={{ margin: '1rem 0' }}>
            <button
              type="button"
              className="primary-btn"
              onClick={() => navigate('/admin/requests')}
            >
              Pending User Join Requests
            </button>
          </div>
        )}

        <NotificationsPanel />

        <section aria-labelledby="communities-heading">
          <h2 id="communities-heading">Public Carpooling Communities</h2>
          <CommunitiesList onUserUpdated={handleUserUpdated} />
        </section>

        <button
          type="button"
          className="primary-btn"
          onClick={handleLogout}
        >
          Log Out
        </button>
      </div>
    </main>
  );
}