import { Outlet } from 'react-router-dom'
import AnnouncementBar from '../components/layout/AnnouncementBar'
import Header from '../components/layout/Header'
import Footer from '../components/layout/Footer'

export default function MainLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <div className="site-chrome contents"><AnnouncementBar /></div>
      <div className="site-chrome contents"><Header /></div>
      <main className="flex-1">
        <Outlet />
      </main>
      <div className="site-chrome contents"><Footer /></div>
    </div>
  )
}
