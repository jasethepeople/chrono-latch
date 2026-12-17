# Project memory

## Product intent & audience

- **Chrono-Latch**: a provable timestamping/proximity attestation app. Devices "latch" a moment by exchanging ultrasonic chirps carrying nonces, measuring time-of-flight to bound distance, and signing capsules (Ed25519). Verification is fully offline.
- Users latch solo (self-latch, personal provable timestamp) or mutually (two devices exchange chirps + signatures). Files attached to a latch are signed by SHA-256 fingerprint only; raw files never leave the device.
- Originally specced as Rust/Tauri native core; this build is browser-native (Vite + React) — same protocol (Ed25519, canonical-JSON digests, ToF distance math), DSP in typed audio code instead of Rust. Device-to-device chirp exchange requires two physical devices with speakers/mics; untested in preview.

## Brand personality & voice

- Stark, honest, security-tool tone: blunt PASS/FAIL results with exact failure lines; "one honest limitation" style transparency about what couldn't be exercised.
- Single-purpose screens, giant primary actions; minimal ceremony.

## Visual design & UX direction

- Three/four-screen flow: **LATCH** (one giant primary button running full capture: record ambient audio, emit 18–20.5 kHz FSK chirp with 128-bit nonce + CRC, listen for reply, compute ToF/distance bound; optional note or file attachment), **VERIFY** (drag-and-drop `.clatch` file or paste ASCII armor → PASS/FAIL with exact failing checks: signature, key binding, distance bound, ToF samples, ambient entropy), **KEYS** (generate/rotate/destroy Ed25519 identity key; copy public key for exchange), **LOG** (session capsules with download-as-`.clatch` and copy-armor).
- Uses lucide-react icons; Tailwind styling; JSX per `.bolt/prompt` stack.

## Decisions, constraints & rationale

- Frame-length semantics: `detectFrame` size arg = total frame length (16-byte nonce + 1 CRC, 17 bytes), not payload+extra CRC byte.
- Verifier treats single-party capsules (sig A only) as a valid self-latch mode; mutual capsules require both signatures. Shared-key capsules that claim mutual mode are rejected.
- ToF samples quantized to integer microseconds in capsule body because canonical JSON rejects floats (12.4 ms → 12400 µs); handshake producer and both UI views use quantized fields.
- OPFS storage unavailable in Node test env → graceful fallback to in-memory storage; same fallback useful for unsupported browsers.
- Identity key lives in browser private app storage (OPFS with fallback) with integrity check; not exportable. **Authentication/key material stays in secure storage — never hardcode or log keys, tokens, or recovery data.**
- Wire protocol: 128-bit nonce, CRC-protected frames, spectral-chirp FSK encoder/decoder at 18–20.5 kHz (inaudible), canonical-JSON digests, Ed25519 signatures, capsule armor format (`.clatch`, ASCII-armorable).
- Any single flipped byte in a capsule must break verification (tamper-evidence is a tested property).
- No extra UI/icon packages beyond the allowed stack unless requested.

## Open questions & assumptions

- Real cross-device chirp exchange (two physical devices) is unexercised; mic/speaker latency and sample-rate drift may need calibration on real hardware.
- Ambient entropy is a verification check — actual entropy-source robustness in the field unvalidated.
- Original Tauri/Rust spec remains unmet; whether a native port is still desired is unconfirmed.
- Distance-bound thresholds and chirp timing (12.4 ms-class samples) are prototype values; may need tuning for range/accuracy targets.