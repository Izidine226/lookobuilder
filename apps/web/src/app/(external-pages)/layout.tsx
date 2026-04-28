import Footer from '@/components/Footer';
import { ReleaseNotesBanner } from '@/components/ReleaseNotesBanner';
import Navbar from '@/app/Navbar';
import { type ReactNode } from 'react';

export default function ExternalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col min-h-screen">
      <Navbar />
      <ReleaseNotesBanner />
      <main className="flex-1">
        {children}
      </main>
      <Footer />
    </div>
  );
}
