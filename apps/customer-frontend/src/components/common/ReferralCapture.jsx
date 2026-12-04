import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth.js'
import { rememberReferralCode } from '../../features/referral/referralStorage.js'

/**
 * Renders nothing. When the address has ?ref=CODE (a friend's link):
 *  - the code is remembered until the visitor signs up, and
 *  - a visitor who is not logged in, arriving on the home page, is taken to the Register page first.
 *    The Register page has a "Skip for now" link, and the redirect removes ?ref from the address, so the normal home
 *    page shows as soon as they leave. Logged-in customers, and links to other pages, are left alone.
 */
export default function ReferralCapture() {
  const { search, pathname } = useLocation()
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()

  useEffect(() => {
    const ref = new URLSearchParams(search).get('ref')
    if (!ref) return
    rememberReferralCode(ref)
    if (pathname === '/' && !isAuthenticated) {
      navigate('/register', { replace: true, state: { fromReferral: true } })
    }
  }, [search, pathname, isAuthenticated, navigate])

  return null
}
