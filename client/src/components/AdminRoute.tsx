import { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import type { UserDto } from '../services/api';

interface AdminRouteProps {
  children: ReactNode;
}

export default function AdminRoute({ children }: AdminRouteProps) {
  const raw = sessionStorage.getItem('currentUser');
  if (!raw) {
    return <Navigate to="/login" replace />;
  }

  try {
    const user = JSON.parse(raw) as UserDto;
    if (user.role !== 'admin') {
      return <Navigate to="/dashboard" replace />;
    }
    return <>{children}</>;
  } catch {
    return <Navigate to="/login" replace />;
  }
}