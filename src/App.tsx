import { useCallback, useEffect, useRef, useState } from 'react';
import { LatchView } from '@/views/LatchView';
import { VerifierView } from '@/views/VerifierView';
import { KeysView } from '@/views/KeysView';
import { CapsuleLog, type LogEntry } from '@/views/CapsuleLog';
import { getOrCreateIdentity, loadIdentity, type Identity } from '@/lib/identity';

type Tab = 'latch' | 'verify' | 'keys' | 'log';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'latch', label: 'LATCH' },
  { id: 'verify', label: 'VERIFY' },
  { id: 'log', label: 'LOG' },
  { id: 'keys', label: 'KEYS' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('latch');
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const logRef = useRef<LogEntry[]>([]);
  logRef.current = log;

  const pushLog = useCallback((entry: Omit<LogEntry, 'id'>) => {
    const withId: LogEntry = { ...entry, id: crypto.randomUUID() };
    setLog((prev) => [withId, ...prev].slice(0, 100));
  }, []);

  useEffect(() => {
    loadIdentity()
      .then((id) => setIdentity(id))
      .catch((e) => setIdentityError(e instanceof Error ? e.message : String(e)));
  }, []);

  const ensureIdentity = useCallback(async () => {
    try {
      const id = await getOrCreateIdentity();
      setIdentity(id);
      setIdentityError(null);
      return id;
    } catch (e) {
      setIdentityError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, []);

  const latchWithKey = identity !== null;

  return (
    <div className="min-h-screen flex flex-col font-mono">
      <header className="border-b border-cl-line px-4 md:px-6 py-3 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <span className="text-cl-acid text-lg font-bold tracking-tighter">CHRONO&#8209;LATCH</span>
          <span className="hidden sm:inline text-cl-dim text-xs border border-cl-line px-2 py-0.5">
            ZERO&#8209;TRUST PHYSICAL PRESENCE PROTOCOL
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className={identity ? 'text-cl-acid' : 'text-cl-amber'}>
            {identity ? `KEY ${identity.keyId.slice(0, 8)}` : latchWithKey ? '' : 'NO KEY'}
          </span>
          <span className="text-cl-dim">v1</span>
        </div>
      </header>

      <nav className="flex border-b border-cl-line text-sm">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 md:px-6 py-2 border-r border-cl-line transition-colors ${
              tab === t.id ? 'bg-cl-panel2 text-cl-acid' : 'text-cl-dim hover:text-cl-text'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="flex-1 px-4 md:px-6 py-6 max-w-5xl w-full mx-auto">
        {identityError && (
          <div className="cl-panel border-cl-red/60 p-4 mb-6 text-cl-red text-sm">
            IDENTITY ERROR: {identityError} — open the KEYS tab to regenerate.
          </div>
        )}
        {tab === 'latch' && <LatchView identity={identity} onEnsureIdentity={ensureIdentity} onLog={pushLog} />}
        {tab === 'verify' && <VerifierView onLog={pushLog} />}
        {tab === 'keys' && <KeysView identity={identity} onIdentity={setIdentity} />}
        {tab === 'log' && <CapsuleLog entries={log} />}
      </main>

      <footer className="border-t border-cl-line px-4 md:px-6 py-2 text-[11px] text-cl-dim flex justify-between flex-wrap gap-2">
        <span>ED25519 · MFSK 18–20.5 kHz · TOF ≤ 10 M</span>
        <span>NO ACCOUNTS · NO SERVERS · NO TELEMETRY</span>
      </footer>
    </div>
  );
}
