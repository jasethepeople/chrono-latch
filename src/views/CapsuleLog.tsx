import { useMemo } from 'react';
import { CapsuleView } from './CapsuleView';
import type { SignedCapsule } from '@/lib/capsule';
import { armor, capsuleFileName } from '@/lib/capsule';

export interface LogEntry {
  id: string;
  createdAt: number;
  capsule: SignedCapsule;
}

export function CapsuleLog({ entries }: { entries: LogEntry[] }) {
  const total = useMemo(() => entries.length, [entries]);

  if (total === 0) {
    return (
      <div className="cl-panel p-8 text-center text-cl-dim text-sm">
        NO CAPSULES LATCHED THIS SESSION.
        <div className="mt-2 text-xs">Run a LATCH to create tamper-evident proof of physical presence.</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="text-xs text-cl-dim">{total} capsule(s) in session log — download any .clatch to share or archive.</div>
      {entries.map((e) => (
        <CapsuleView key={e.id} capsule={e.capsule} fileName={capsuleFileName(e.capsule)} />
      ))}
    </div>
  );
}

export function downloadCapsule(capsule: SignedCapsule, fileName: string) {
  const blob = new Blob([armor(capsule)], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
