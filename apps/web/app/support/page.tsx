'use client';

import { ChatPanel } from '@/components/chat-panel';
import { useMe } from '@/lib/auth';

export default function SupportPage() {
  const { data: me } = useMe();
  if (!me) return <p className="text-muted-foreground">Login required.</p>;
  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold">Support</h1>
      <p className="text-muted-foreground text-sm">
        Talk directly with an admin about any issue.
      </p>
      <ChatPanel supportRoom />
    </div>
  );
}
