import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { FEATURES } from '../config/features'
import ScrollToTop from '../components/common/ScrollToTop.jsx'
import ReferralCapture from '../components/common/ReferralCapture.jsx'
import MainLayout from '../layouts/MainLayout'
import Home from '../pages/Home'
import Products from '../pages/Products'
import ProductDetail from '../pages/ProductDetail'
import Customiser from '../pages/Customiser'
import StandCustomiser from '../pages/StandCustomiser'
import NameplateCustomiser from '../pages/NameplateCustomiser'
import QRStandCustomiser from '../pages/QRStandCustomiser'
import CustomisationHub from '../pages/CustomisationHub'
import Cart from '../pages/Cart'
import Addresses from '../pages/Addresses'
import Checkout from '../pages/Checkout'
import OrderSuccess from '../pages/OrderSuccess'
import TrackOrder from '../pages/TrackOrder'
import Login from '../pages/Login'
import Register from '../pages/Register'
import MyOrders from '../pages/MyOrders'
import Wallet from '../pages/Wallet'
import Referral from '../pages/Referral'
import OrderDetails from '../pages/OrderDetails'
import Wishlist from '../pages/Wishlist'
import Contact from '../pages/Contact'
import PolicyPage from '../pages/policies/PolicyPage'
import NotFound from '../pages/NotFound'
import BrandLoader from '../components/common/BrandLoader.jsx'

const LithophaneLampCreator = lazy(() => import('../pages/LithophaneLampCreator'))

// The Photo Lamp pages now open the new Lithophane Lamp Creator. The old Photo Lamp studio stays in the
// code (and its backend) for existing orders and as a fallback if the lamp feature flag is turned off.
const lampCreatorPage = (
  <Suspense fallback={<BrandLoader title="Loading…" />}>
    <LithophaneLampCreator />
  </Suspense>
)
// Old Photo Lamp addresses (links, bookmarks) go to the new page at /lithophane-lamp.
// the old Photo Lamp is gone: its address now opens the lamp creator
const photoLampPage = <Navigate to="/lithophane-lamp" replace />

export default function AppRoutes() {
  return (
    <>
      <ScrollToTop />
      <ReferralCapture />
      <Routes>
        <Route element={<MainLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/products" element={<Products />} />
          <Route path="/products/:slug" element={<ProductDetail />} />
          <Route path="/3d-customisation" element={<CustomisationHub />} />
          <Route path="/customise/hub" element={<CustomisationHub />} />
          <Route path="/customise" element={<Customiser />} />
          <Route path="/customise/keychain" element={<Customiser />} />
          <Route path="/customise/name-keychain" element={<Customiser />} />
          <Route path="/customise/stand" element={<StandCustomiser />} />
          <Route path="/customise/nameplate" element={<NameplateCustomiser />} />
          <Route path="/customise/qr-stand" element={<QRStandCustomiser />} />
          <Route path="/customise/photo-lamp" element={photoLampPage} />
          <Route path="/customise/lithophane" element={photoLampPage} />
          <Route path="/customise/photo-lamp-studio" element={photoLampPage} />
          {FEATURES.lithophaneLamp && <Route path="/lithophane-lamp" element={lampCreatorPage} />}
          <Route path="/customise/:productId" element={<Navigate to="/customise" replace />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/wishlist" element={<Wishlist />} />
          <Route path="/addresses" element={<Addresses />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/order-success/:orderId" element={<OrderSuccess />} />
          <Route path="/track-order" element={<TrackOrder />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/my-orders" element={<MyOrders />} />
          <Route path="/wallet" element={<Wallet />} />
          <Route path="/referral" element={<Referral />} />
          <Route path="/orders/:orderId" element={<OrderDetails />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/shipping-delivery" element={<PolicyPage slug="shipping-delivery" />} />
          <Route path="/returns-refunds" element={<PolicyPage slug="returns-refunds" />} />
          <Route path="/privacy-policy" element={<PolicyPage slug="privacy-policy" />} />
          <Route path="/terms-of-service" element={<PolicyPage slug="terms-of-service" />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  )
}
