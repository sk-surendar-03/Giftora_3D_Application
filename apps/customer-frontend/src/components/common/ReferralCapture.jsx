import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { rememberReferralCode } from '../../features/referral/referralStorage.js'

/** Renders nothing. When the address has ?ref=CODE (a friend's link), the code is remembered until the visitor signs up. */
export default function ReferralCapture() {
  const { search } = useLocation()
  useEffect(() => {
    const ref = new URLSearchParams(search).get('ref')
    if (ref) rememberReferralCode(ref)
  }, [search])
  return null
}
