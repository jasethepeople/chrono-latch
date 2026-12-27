# CHRONO-LATCH

A web app for "physical handshake proofs" — a timing/latching concept built as a Vite + React + TypeScript single-page application, with an AudioWorklet processor and a Supabase client dependency.

## What's inside

- `src/App.tsx`, `src/main.tsx`, `src/views/`, `src/lib/` — the application.
- `public/acoustic-processor.js` — an AudioWorklet processor loaded by the page.
- `.bolt/` — the Bolt project configuration and prompt history from the original build.
- `index.html` — entry page (title: "CHRONO-LATCH // Physical Handshake Proofs").

## Tech

React 18, TypeScript, Vite, Tailwind CSS, Supabase JS client, Lucide icons. Tests with Vitest; linting with ESLint.

## Run

```sh
npm install
npm run dev
```

## Status

Prototype generated from a Vite starter and iterated in Bolt; kept as a working snapshot.
