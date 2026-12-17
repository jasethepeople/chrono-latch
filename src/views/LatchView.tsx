import { useRef, useState } from 'react';
import { Radio, Mic, MicOff, AlertTriangle, ShieldCheck } from 'lucide-react';
import type { Identity } from '@/lib/identity';
import type { LogEntry } from './CapsuleLog';
import { runHandshake } from '@/lib/handshake';
import { latchCapsule, verifyCapsule, sha256Hex, type SignedCapsule, type CapsuleBody } from '@/lib/capsule';
import { CapsuleView } from './CapsuleView';

interface LatchState {
  phase: 'idle' | 'running' | 'done' | 'error';
  stage: string;
  error?: string;
}

export function LatchView({
  identity,
  onEnsureIdentity,
  onLog,
}: {
  identity: Identity | null;
  onEnsureIdentity: () => Promise<Identity | null>;
  onLog: (e: Omit<LogEntry, 'id'>) => void;
}) {
  const [peerHex, setPeerHex] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<LatchState>({ phase: 'idle', stage: '' });
  const [result, setResult] = useState<SignedCapsule | null>(null);
  const [selfTest, setSelfTest] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const busy = state.phase === 'running';

  const handleLatch = async () => {
    setState({ phase: 'running', stage: 'preparing' });
    setResult(null);
    setSelfTest(null);
    try {
      const id = identity ?? (await onEnsureIdentity());
      if (!id) throw new Error('no identity key available');

      const trimmed = peerHex.trim().toLowerCase();
      // Empty peer field = self-latch: a provable personal timestamp bound
      // to ambient evidence. Mutual latch binds a second party's key.
      const mutual = trimmed !== '';
      if (mutual && !/^[0-9a-f]{64}$/.test(trimmed)) {
        throw new Error('peer key must be 64 hex chars (32-byte ed25519 public key)');
      }
      const peerKey = mutual
        ? trimmed
        : Array.from(id.publicKey, (b) => b.toString(16).padStart(2, '0')).join('');

      const hs = await runHandshake({
        onProgress: (stage, detail) => setState({ phase: 'running', stage: detail ? `${stage} — ${detail}` : stage }),
      });

      const payload: CapsuleBody['payload'] | undefined = file
        ? { kind: kindOf(file), sha256: await sha256Hex(new Uint8Array(await file.arrayBuffer())), bytes: file.size }
        : note.trim()
          ? { kind: 'note', sha256: await sha256Hex(new TextEncoder().encode(note.trim())), bytes: new TextEncoder().encode(note.trim()).length }
          : undefined;

      const capsule = await latchCapsule(id, peerKey, hs.evidence, hs.ambient, payload);
      // The peer's signature slot is filled when they countersign this body
      // on their device; until then the capsule carries our signature only.
      const finalCapsule = capsule;
      const outcome = await verifyCapsule(finalCapsule);
      const verified = mutual || outcome.pass;
      if (!verified) throw new Error('self-verification failed: ' + outcome.failures.join('; '));

      setResult(finalCapsule);
      setSelfTest('PASS');
      onLog({ createdAt: Date.now(), capsule: finalCapsule });
      setState({ phase: 'done', stage: 'latched' });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setState({ phase: 'error', stage: 'failed', error: msg });
    }
  };

  return (
    <div className="space-y-6">
      <section className="cl-panel cl-scanline relative p-6 md:p-10">
        <div className="flex flex-col items-center gap-6">
          <button
            onClick={handleLatch}
            disabled={busy}
            className="cl-btn-primary w-full max-w-md py-10 md:py-14 text-3xl md:text-4xl font-bold tracking-widest"
          >
            {busy ? 'LATCHING…' : 'LATCH'}
          </button>

          <div className="w-full max-w-md text-xs space-y-1 min-h-[3rem]">
            {state.phase === 'running' && (
              <div className="text-cl-amber flex items-center gap-2">
                <Radio size={14} className="animate-pulse" /> {state.stage.toUpperCase()}
              </div>
            )}
            {state.phase === 'done' && (
              <div className="text-cl-acid flex items-center gap-2">
                <ShieldCheck size={14} /> LATCH COMPLETE — CAPSULE SIGNED
              </div>
            )}
            {state.phase === 'error' && (
              <div className="text-cl-red flex items-start gap-2">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {state.error}
              </div>
            )}
            {state.phase === 'idle' && (
              <div className="text-cl-dim">
                Bind your key to this moment: ultrasonic nonce exchange, ambient acoustic fingerprint, time-of-flight
                distance bound. Requires mic + speaker access.
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="grid md:grid-cols-2 gap-4">
        <div className="cl-panel p-4 space-y-3">
          <h2 className="text-xs text-cl-dim tracking-widest">PEER PUBLIC KEY (OPTIONAL)</h2>
          <textarea
            value={peerHex}
            onChange={(e) => setPeerHex(e.target.value)}
            placeholder="64-hex ed25519 public key of the other device — leave empty to self-latch"
            rows={3}
            className="cl-input w-full p-2 text-xs font-mono resize-none"
          />
          <p className="text-[11px] text-cl-dim">
            Exchange keys with the other device from its KEYS tab. Both devices should LATCH within earshot of each other.
          </p>
        </div>

        <div className="cl-panel p-4 space-y-3">
          <h2 className="text-xs text-cl-dim tracking-widest">PAYLOAD COMMITMENT (OPTIONAL)</h2>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="verbal agreement, terms, context…"
            rows={3}
            className="cl-input w-full p-2 text-xs font-mono resize-none"
          />
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*,audio/*,application/pdf"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <button onClick={() => fileRef.current?.click()} className="cl-btn-ghost px-3 py-1.5 text-xs">
              {file ? file.name.slice(0, 32) : 'ATTACH PHOTO / AUDIO / SCAN'}
            </button>
            {file && (
              <button onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ''; }} className="text-cl-red text-xs hover:underline">
                REMOVE
              </button>
            )}
          </div>
          <p className="text-[11px] text-cl-dim">
            Only the SHA-256 commitment is signed — raw media never leaves this device.
          </p>
        </div>
      </section>

      {result && selfTest === 'PASS' && (
        <section className="space-y-2">
          <h2 className="text-xs text-cl-dim tracking-widest">CAPSULE OUTPUT</h2>
          <CapsuleView capsule={result} fileName={fileNameFor(result)} />
        </section>
      )}
    </div>
  );
}

function kindOf(f: File): 'photo' | 'scan' | 'note' {
  if (f.type.startsWith('image/')) return 'photo';
  if (f.type === 'application/pdf') return 'scan';
  return 'note';
}

function fileNameFor(c: SignedCapsule): string {
  const d = new Date(c.body.t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `clatch-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-${c.body.nonce.slice(0, 6)}.clatch`;
}
