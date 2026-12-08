import type { ReactNode } from 'react';
import { Brand } from './Brand';

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth__card">
        <Brand large />
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
