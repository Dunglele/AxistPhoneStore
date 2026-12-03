import { Outlet } from 'react-router-dom';
import { Navbar } from './slices/Navbar';
import { Footer } from './slices/Footer';
import { MessengerAiChat } from '../components/store/MessengerAiChat';

export function WebsiteLayout() {
  return (
    <div className="min-h-screen flex flex-col bg-[#f5f5f7] text-[#1d1d1f]">
      <Navbar />
      <main id="main-content" className="flex-1">
        <Outlet />
      </main>
      <Footer />
      <MessengerAiChat />
    </div>
  );
}
