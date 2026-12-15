import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { UserDto } from '../services/api';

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

  const [user] = useState<UserDto | null>(readStoredUser);
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const handleLogout = () => {
    sessionStorage.removeItem('currentUser');
    sessionStorage.removeItem('authToken');
    navigate('/login');
  };

  return (
    <main className="auth-container">
      <div className="auth-card">
        <h1>{user ? `Welcome, ${user.fullName}!` : 'Welcome!'}</h1>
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

        <section aria-labelledby="communities-heading">
          <h2 id="communities-heading">Your Carpooling Communities</h2>
          <p>
            You haven&apos;t joined any communities yet. Community browsing and ride
            matching will appear here soon.
          </p>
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