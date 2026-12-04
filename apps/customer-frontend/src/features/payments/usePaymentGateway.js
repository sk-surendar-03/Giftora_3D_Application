import { useEffect, useState } from 'react'
import { fetchPaymentConfig } from './paymentsApi.js'

/** 'razorpay' when online payment is switched on, 'manual' when it is not, null while loading or if it cannot be told. */
export function usePaymentGateway() {
  const [gateway, setGateway] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    fetchPaymentConfig(controller.signal)
      .then((c) => setGateway(c.gateway))
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return gateway
}
