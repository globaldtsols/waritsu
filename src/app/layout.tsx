import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '和律 | AI Control Room',
  description: '5つのAIセッションを安全に運用するモックダッシュボード',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
