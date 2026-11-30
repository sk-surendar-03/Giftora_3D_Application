import { Routes, Route, Navigate } from 'react-router-dom'
import ScrollToTop from '../components/common/ScrollToTop.jsx'
import MainLayout from '../layouts/MainLayout'
import Home from '../pages/Home'
import Products from '../pages/Products'
import ProductDetail from '../pages/ProductDetail'
import Customiser from '../pages/Customiser'
import StandCustomiser from '../pages/StandCustomiser'
import NameplateCustomiser from '../pages/NameplateCustomiser'
import QRStandCustomiser from '../pages/QRStandCustomiser'
import PhotoLampCustomiser from '../pages/PhotoLampCustomiser'
import LithoboxCreator from '../features/lithoboxEmbed/pages/LithoboxCreator'
import LithoboxOpenSource from '../features/lithoboxEmbed/pages/LithoboxOpenSource'
import CustomisationHub from '../pages/CustomisationHub'
import Cart from '../pages/Cart'
import Addresses from '../pages/Addresses'
import Checkout from '../pages/Checkout'
import OrderSuccess from '../pages/OrderSuccess'
import TrackOrder from '../pages/TrackOrder'
import Login from '../pages/Login'
import Register from '../pages/Register'
import MyOrders from '../pages/MyOrders'
import OrderDetails from '../pages/OrderDetails'
import Wishlist from '../pages/Wishlist'
import Contact from '../pages/Contact'
import PolicyPage from '../pages/policies/PolicyPage'
import NotFound from '../pages/NotFound'

export default function AppRoutes() {
  return (
    <>
      <ScrollToTop />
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
          <Route path="/customise/photo-lamp" element={<PhotoLampCustomiser />} />
          <Route path="/customise/lithophane" element={<PhotoLampCustomiser />} />
          <Route path="/customise/photo-lamp-studio" element={<PhotoLampCustomiser />} />
          <Route path="/customise/lithobox-creator" element={<LithoboxCreator />} />
          <Route path="/open-source/lithobox-creator" element={<LithoboxOpenSource />} />
          {/* Giftora cleanup (dated 2026-11-29, see GIFTORA_LITHOBOX_THREE_SHAPES_IMPLEMENTATION_REPORT.md):
              Native Lithophane Studio was removed; /customise/lithobox-creator is now the
              single lithophane-creation experience. Redirect any old link/bookmark there. */}
          <Route path="/customise/lithophane-native" element={<Navigate to="/customise/lithobox-creator" replace />} />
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
