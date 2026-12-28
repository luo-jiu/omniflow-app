import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';

export const RequireAuth: React.FC<{ children: JSX.Element; fallback?: React.ReactNode }> = ({ children, fallback = null }) => {
  const { isLoggedIn, loading } = useAuth();
  if (loading) {
    return fallback;
  }
  if (!isLoggedIn) {
    return <Navigate to="/login" replace />;
  }
  return children;
};

export const RootRedirect: React.FC = () => {
  const { isLoggedIn, loading } = useAuth();
  if (loading) {
    return null;
  }
  return <Navigate to={isLoggedIn ? '/libraries' : '/login'} replace />;
};
