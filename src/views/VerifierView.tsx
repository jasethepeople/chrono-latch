import { useRef, useState } from 'react';
import { Upload, FileWarning, ShieldCheck, ShieldX } from 'lucide-react';
import { dearmor, verifyCapsule, type VerifyOutcome } from '@/lib/capsule';
import type { LogEntry } from './CapsuleLog';

export function VerifierView({ onLog }: { onLog: (e: Omit<LogEntry, 'id'>) => void }) {
  const [outcome, setOutcome] = useState<VerifyOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleText = async (text: string) => {
    setError(null);
    setOutcome(null);
    try {
      const capsule = dearmor(text);
      const result = await verifyCapsule(capsule);
      setOutcome(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleFile = async (f: File) => {
    const text = await f.text();
    await handleText(text);
  };

  return (
    <div className="space-y-6">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFile(f);
        }}
        onClick={() => inputRef.current?.click()}
        className={`cl-panel border-dashed p-10 md:p-14 text-center cursor-pointer transition-colors ${
          dragging ? 'border-cl-acid bg-cl-panel2' : ''
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".clatch,.txt,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
          }}
        />
        <Upload size={28} className="mx-auto mb-3 text-cl-dim" />
        <div className="text-sm">DROP A .CLATCH FILE — OR PASTE ASCII ARMOR BELOW</div>
        <div className="text-[11px] text-cl-dim mt-2">Verification is fully offline. Nothing is uploaded anywhere.</div>
      </div>

      <div className="cl-panel p-4">
        <h2 className="text-xs text-cl-dim tracking-widest mb-2">PASTE ARMOR</h2>
        <textarea
          rows={5}
          placeholder={'-----BEGIN CHRONO-LATCH CAPSULE-----\n...\n-----END CHRONO-LATCH CAPSULE-----'}
          onChange={(e) => void handleText(e.target.value)}
          className="cl-input w-full p-2 text-[11px] font-mono resize-y"
        />
      </div>

      {error && (
        <div className="cl-panel border-cl-red p-6 flex items-center gap-3 text-cl-red">
          <FileWarning size={20} />
          <div>
            <div className="font-bold">UNREADABLE</div>
            <div className="text-xs mt-1">{error}</div>
          </div>
        </div>
      )}

      {outcome && <Verdict outcome={outcome} onLog={onLog} />}
    </div>
  );
}

function Verdict({ outcome, onLog }: { outcome: VerifyOutcome; onLog: (e: Omit<LogEntry, 'id'>) => void }) {
  if (outcome.body && outcome.pass) {
    onLog({ createdAt: Date.now(), capsule: { body: outcome.body, signatures: { a: '', b: '' } } });
  }

  return (
    <div className={`cl-panel p-6 md:p-8 ${outcome.pass ? 'border-cl-acid' : 'border-cl-red'}`}>
      <div className={`flex items-center gap-4 ${outcome.pass ? 'text-cl-acid' : 'text-cl-red'}`}>
        {outcome.pass ? <ShieldCheck size={40} /> : <ShieldX size={40} />}
        <div>
          <div className="text-4xl font-bold tracking-widest">{outcome.pass ? 'PASS' : 'FAIL'}</div>
          <div className="text-xs mt-1 text-cl-dim">
            {outcome.pass ? 'Cryptographic integrity proven. Capsule is authentic and intact.' : 'Verification failed. Do not trust this capsule.'}
          </div>
        </div>
      </div>

      {outcome.body && (
        <div className="mt-6 grid gap-2 text-xs">
          <Detail label="LATCHED AT" value={new Date(outcome.body.t).toISOString()} />
          <Detail label="PARTY A KEY" value={outcome.body.keys.a} />
          <Detail label="PARTY B KEY" value={outcome.body.keys.b} />
          <Detail label="DISTANCE BOUND" value={`≤ ${(outcome.body.acoustic.distanceBoundCm / 100).toFixed(2)} m (acoustic ToF)`} />
          <Detail label="AMBIENT ENTROPY" value={`${outcome.body.ambient.entropyBits} bits`} />
          {outcome.body.payload && (
            <Detail label="PAYLOAD HASH" value={outcome.body.payload.sha256} />
          )}
        </div>
      )}

      <div className="mt-6 space-y-1">
        {outcome.checks.map((c) => (
          <div key={c.name} className="flex justify-between text-xs border-b border-cl-line/50 pb-1">
            <span className="text-cl-dim">{c.name}</span>
            <span className={c.ok ? 'text-cl-acid' : 'text-cl-red'}>
              {c.ok ? '✓' : '✗'} {c.detail}
            </span>
          </div>
        ))}
      </div>

      {outcome.failures.length > 0 && (
        <div className="mt-4 text-xs text-cl-red">
          {outcome.failures.map((f) => (
            <div key={f}>— {f}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-cl-line/50 pb-1">
      <span className="text-cl-dim shrink-0">{label}</span>
      <span className="text-right break-all">{value}</span>
    </div>
  );
}
