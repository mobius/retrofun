# retrofun

Browser-based multiplayer arcade rooms.

- Host loads a ROM locally in the browser (ROM is not uploaded).
- Host streams video to other players via WebRTC.
- Players pick seats (P2–P4) and send inputs back to the host via WebRTC DataChannel.

This project currently targets Capcom CPS1 titles (e.g. `knights.zip`) using EmulatorJS + FBNeo.

## How It Works

- Emulation runs on the host page using EmulatorJS (self-hosted under `public/emulatorjs/`).
- The host captures the emulator canvas with `canvas.captureStream()` and sends it to guests.
- Guests receive the video stream and send input events back to the host.
- Signaling (offer/answer/ice + basic room events) supports two modes:
  - `ws`: a local WebSocket server at `api/signal.ts`
  - `supabase`: Supabase Realtime broadcast channel (default in production)

## Quick Start (Local)

1) Install deps

```bash
npm install
```

2) Start signaling server + Vite dev server

```bash
npm run dev:all
```

3) Open the app

- Host: `http://localhost:5173/` → create a room → choose a ROM (`knights.zip`)
- Guest: open the same room URL in another browser/window → occupy a seat (P2–P4)

## Environment Variables

Copy `.env.example` to `.env`.

- `VITE_SIGNALING_MODE`
  - `ws` (default in dev)
  - `supabase` (default in production)
- `VITE_SIGNALING_URL` (only used when `VITE_SIGNALING_MODE=ws`)
  - default: `ws://localhost:5174`
- `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` (required when `VITE_SIGNALING_MODE=supabase`)

## Notes / Limitations

- Browsers can throttle background tabs; keep the host page in the foreground for best stability.
- ROM compatibility depends on the exact ROM set expected by FBNeo.
- EmulatorJS assets are self-hosted to avoid CDN/CORS issues.

## Security

- Do not commit `.env` (it is gitignored).
- `.vercel/` is ignored and not tracked.
- The app does not upload ROM files; they are loaded locally in the host browser.

## Development Commands

```bash
npm run dev        # Vite dev server
npm run dev:all    # Vite + local signaling server (ws)
npm run build      # production build
npm run check      # typecheck
```
