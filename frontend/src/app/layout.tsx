import type { Metadata } from 'next';
import './globals.css';
import 'sweetalert2/dist/sweetalert2.min.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'Intern Employee Dashboard',
  description: 'Multi-tenant enterprise intern management platform',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-gray-50 text-gray-900 antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
