import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/providers';
import { TopNav } from '@/components/top-nav';

export const metadata: Metadata = {
  title: 'P2P Crypto Exchange',
  description: 'Buy and sell crypto peer-to-peer',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col">
        <Providers>
          <TopNav />
          <main className="flex-1 container mx-auto max-w-6xl px-4 py-8">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
