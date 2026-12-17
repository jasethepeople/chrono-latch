import { useState } from 'react';
import { Download, Copy, Check } from 'lucide-react';
import type { SignedCapsule } from '@/lib/capsule';
import { armor } from '@/lib/capsule';
import { downloadCapsule } from './CapsuleLog';

export function CapsuleView({ capsule, fileName }: { capsule: SignedCapsule; fileName: string }) {
  const [showArmor, setShowArmor] = useState(false);
  const [copied, setCopied] = useState(false);
  const b = capsule.body;

  const copy = async () => {
    await navigator.clipboard.writeText(armor(capsule));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="cl-panel">
      <div className="flex items-center justify-between px-4 py-2 border-b border-cl-line text-xs">
        <span className="text-cl-acid">{fileName}</span>
        <div className="flex gap-2">
          <button onClick={copy} className="cl-btn-ghost px-2 py-1 flex items-center gap-1" title="Copy ASCII armor">
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? 'COPIED' : 'ARMOR'}
          </button>
          <button onClick={() => downloadCapsule(capsule, fileName)} className="cl-btn-ghost px-2 py-1 flex items-center gap-1">
            <Download size={12} /> .CLATCH
          </button>
        </div>
      </div>

      <div className="p-4 grid gap-2 text-xs">
        <Row label="TIME (UTC)" value={new Date(b.t).toISOString()} />
        <Row label="KEY A" value={b.keys.a.slice(0, 16) + '…'} />
        <Row label="KEY B" value={b.keys.b.slice(0, 16) + '…'} />
        <Row label="DISTANCE BOUND" value={`≤ ${(b.acoustic.distanceBoundCm / 100).toFixed(2)} m`} />
        <Row label="TOF SAMPLES" value={`${b.acoustic.tofSamplesUs.length} · median ${(median(b.acoustic.tofSamplesUs) / 1000).toFixed(1)} ms`} />
        <Row label="AMBIENT ENTROPY" value={`${b.ambient.entropyBits} bits · sketch ${b.ambient.spectrumSketch.slice(0, 12)}…`} />
        <Row label="SIGNAL QUALITY" value={`${b.acoustic.signalQualityPct}%`} />
        {b.payload && <Row label="PAYLOAD" value={`${b.payload.kind} · sha256 ${b.payload.sha256.slice(0, 16)}… · ${b.payload.bytes} B`} />}
        <Row label="NONCE" value={b.nonce.slice(0, 16) + '…'} />
        <div className="flex gap-2 pt-1">
          <SigTag ok={capsule.signatures.a.length > 0} label="SIG A" />
          <SigTag ok={capsule.signatures.b.length > 0} label="SIG B" />
        </div>
      </div>

      {showArmor && (
        <pre className="mx-4 mb-4 p-3 bg-cl-panel2 border border-cl-line text-[10px] leading-relaxed overflow-x-auto max-h-48 text-cl-dim">
          {armor(capsule)}
        </pre>
      )}
      <button
        onClick={() => setShowArmor((s) => !s)}
        className="px-4 pb-3 text-[11px] text-cl-dim hover:text-cl-acid transition-colors text-left"
      >
        {showArmor ? '▾ HIDE ARMOR' : '▸ SHOW ARMOR'}
      </button>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-cl-line/50 pb-1">
      <span className="text-cl-dim">{label}</span>
      <span className="text-right break-all">{value}</span>
    </div>
  );
}

function SigTag({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`px-2 py-0.5 text-[10px] ${ok ? 'cl-tag-pass' : 'cl-tag-fail'}`}>
      {label} {ok ? 'PRESENT' : 'PENDING'}
    </span>
  );
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
