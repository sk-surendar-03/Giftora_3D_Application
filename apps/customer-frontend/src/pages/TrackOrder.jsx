import { Navigate } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth.js'
import BrandLoader from '../components/common/BrandLoader.jsx'

export default function TrackOrder() {
  const { isAuthenticated, isLoading } = useAuth()

  if (isLoading) {
    return (
      <BrandLoader title="Loading…" />
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: '/my-orders' }} replace />
  }

  return <Navigate to="/my-orders" replace />
}
