import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import DashboardPage from './pages/DashboardPage';
import CommunityPage from './pages/CommunityPage';
import AdminRequestsPage from './pages/AdminRequestsPage';
import AdminComplaintsPage from './pages/AdminComplaintsPage';
import AdminOngoingRidesPage from './pages/AdminOngoingRidesPage';
import AdminRoute from './components/AdminRoute';
import ProfilePage from './pages/ProfilePage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/communities/:id" element={<CommunityPage />} />
     <Route path="/profile" element={<ProfilePage />} />
      <Route
        path="/admin/requests"
        element={
          <AdminRoute>
            <AdminRequestsPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/complaints"
       element={
         <AdminRoute>
           <AdminComplaintsPage />
         </AdminRoute>
       }
     />
     <Route
       path="/admin/rides"
       element={
         <AdminRoute>
           <AdminOngoingRidesPage />
         </AdminRoute>
       }
      />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}