import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { BottomNav } from './components/BottomNav';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PointsConfettiModal } from './components/PointsConfettiModal';
import { ToastContainer } from './components/Toast';
import { AppStateProvider, useAppState } from './context/AppStateContext';
import { AuthPage } from './pages/AuthPage';
import { CleanupDetailPage } from './pages/CleanupDetailPage';
import { CommunityPage } from './pages/CommunityPage';
import { HomePage } from './pages/HomePage';
import { MapPage } from './pages/MapPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ProfilePage } from './pages/ProfilePage';
import { ReportPage } from './pages/ReportPage';
import { SplashPage } from './pages/SplashPage';

function ProtectedRoute({ children }: { children: React.ReactElement }) {
  const { authReady, authUser, isVerifiedUser } = useAppState();

  if (!authReady) {
    return (
      <div className="min-h-dvh bg-[#F8FAFC] flex flex-col items-center justify-center gap-3 text-slate-600">
        <div className="w-8 h-8 rounded-full border-3 border-[#136F78] border-t-transparent animate-spin" />
        <p className="text-xs font-semibold">수호대 보안 연결 확인 중...</p>
      </div>
    );
  }

  if (!authUser) {
    return <Navigate to="/login" replace />;
  }

  if (!isVerifiedUser) {
    return <Navigate to="/login?verify=pending" replace />;
  }

  return children;
}

function AppRoutes() {
  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-slate-900">
      <ToastContainer />
      <PointsConfettiModal />

      <Routes>
        <Route path="/" element={<SplashPage />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<AuthPage />} />

        <Route
          path="/home"
          element={
            <ProtectedRoute>
              <HomePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/map"
          element={
            <ProtectedRoute>
              <MapPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/report"
          element={
            <ProtectedRoute>
              <ReportPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/cleanup/:eventId"
          element={
            <ProtectedRoute>
              <CleanupDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/community"
          element={
            <ProtectedRoute>
              <CommunityPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/notifications"
          element={
            <ProtectedRoute>
              <NotificationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <ProfilePage />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      <BottomNav />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppStateProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AppStateProvider>
    </ErrorBoundary>
  );
}
