import { useEffect, useState } from 'react';
import { KeyRound, Trash2, RefreshCw, Check, Copy } from 'lucide-react';
import type { Identity } from '@/lib/identity';
import { createIdentity, destroyIdentity, getOrCreateIdentity } from '@/lib/identity';

export function KeysView({
  identity,
  onIdentity,
}: {
  identity: Identity | null;
  onIdentity: (id: Identity | null) => void;
}) {
  const [pubHex, setPubHex] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);

  useEffect(() => {
    if (identity) {
      setPubHex(Array.from(identity.publicKey, (b) => b.toString(16).padStart(2, '0')).join(''));
    } else {
      setPubHex('');
    }
  }, [identity]);

  const rotate = async () => {
    setBusy(true);
    try {
      await destroyIdentity();
      const id = await createIdentity();
      onIdentity(id);
    } finally {
      setBusy(false);
      setConfirmWipe(false);
    }
  };

  const wipe = async () => {
    setBusy(true);
    try {
      await destroyIdentity();
      onIdentity(null);
      setPubHex('');
    } finally {
      setBusy(false);
      setConfirmWipe(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(pubHex);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="cl-panel p-6 space-y-4">
        <div className="flex items-center gap-2 text-cl-acid">
          <KeyRound size={16} />
          <h2 className="text-sm tracking-widest">IDENTITY KEY</h2>
        </div>

        {identity ? (
          <>
            <div>
              <div className="text-xs text-cl-dim mb-1">PUBLIC KEY (SHARE THIS — 64 HEX CHARS)</div>
              <div className="flex gap-2">
                <code className="cl-input flex-1 p-2 text-[11px] break-all">{pubHex}</code>
                <button onClick={copy} className="cl-btn-ghost px-3" title="Copy public key">
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-cl-dim">KEY ID</div>
                <div>{identity.keyId}</div>
              </div>
              <div>
                <div className="text-cl-dim">CREATED</div>
                <div>{new Date(identity.createdAt).toLocaleString()}</div>
              </div>
            </div>
            <p className="text-[11px] text-cl-dim">
              Generated on this device with OS-level cryptographic randomness. The private key never leaves this browser's
              private storage — it cannot be exported, synced, or recovered. Give the other party your public key (above)
              before LATCHing together.
            </p>
          </>
        ) : (
          <div className="text-sm text-cl-dim">
            No identity key on this device yet. One is created automatically on your first LATCH, or create one now.
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-2">
          {!identity && (
            <button onClick={() => void getOrCreateIdentity().then(onIdentity)} disabled={busy} className="cl-btn-primary px-4 py-2 text-sm">
              GENERATE KEY
            </button>
          )}
          {identity && (
            <button onClick={() => void rotate()} disabled={busy} className="cl-btn-ghost px-4 py-2 text-sm flex items-center gap-2">
              <RefreshCw size={13} /> ROTATE KEY
            </button>
          )}
          {identity && !confirmWipe && (
            <button onClick={() => setConfirmWipe(true)} disabled={busy} className="cl-btn-ghost px-4 py-2 text-sm flex items-center gap-2 text-cl-red border-cl-red/40 hover:border-cl-red hover:text-cl-red">
              <Trash2 size={13} /> WIPE
            </button>
          )}
          {identity && confirmWipe && (
            <div className="flex gap-2 items-center text-xs">
              <span className="text-cl-red">Destroy this key forever? Existing capsules still verify, but you cannot sign new ones with it.</span>
              <button onClick={() => void wipe()} disabled={busy} className="cl-btn-ghost px-3 py-1 text-cl-red border-cl-red">
                CONFIRM WIPE
              </button>
              <button onClick={() => setConfirmWipe(false)} className="cl-btn-ghost px-3 py-1">
                CANCEL
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="cl-panel p-6 text-xs space-y-2 text-cl-dim">
        <h3 className="text-cl-text tracking-widest text-sm mb-2">THREAT MODEL</h3>
        <p>• Keys are Ed25519, generated locally. No server ever sees them.</p>
        <p>• Capsules are signed over canonical JSON; any byte flipped anywhere in the body breaks both signatures.</p>
        <p>• Acoustic ToF bounds distance to ≤ 10 m; a remote attacker cannot fake round-trip sound travel.</p>
        <p>• Ambient entropy is a sketch, not a secret — it makes the moment unrepeatable, not the capsule unreadable.</p>
        <p>• Wiping the key does not retroactively invalidate capsules: old signatures still verify offline.</p>
      </div>
    </div>
  );
}
