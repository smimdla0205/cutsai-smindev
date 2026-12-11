import type { Metadata } from 'next';
import { connection } from 'next/server';
import { WorkspaceProvider } from '@/components/workspace-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import './globals.css';

export const metadata: Metadata = { title: '컷사이 · 웹툰 번역 작업실', description: '웹툰 원본과 번역본을 컷별로 검수하는 작업실' };
export default async function RootLayout({ children }: Readonly<{children: React.ReactNode}>) {
  // 첫 응답부터 요청 URL의 샘플 모드를 메뉴와 본문에 함께 반영한다.
  await connection();
  return <html lang="ko"><body className="bg-page font-sans text-foreground">
    <WorkspaceProvider><WorkspaceShell>{children}</WorkspaceShell></WorkspaceProvider>
  </body></html>;
}
