# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Eye Guard Desktop is a cross-platform desktop app (macOS/Windows) built with **Tauri 2 + React 19 + TypeScript + MediaPipe**. It uses the local camera to detect how long the user has been staring at the screen and fires system notifications at configurable intervals. All face processing runs locally via MediaPipe — no data leaves the device.

## Commands

### Development

```bash
npm run dev          # Start Vite dev server + Tauri dev window
npm run build        # Build frontend (dist/) + Tauri release binary
npm run tauri <cmd>  # Direct Tauri CLI access (e.g. tauri build --debug)
```

Tauri dev launches a native window connected to `http://localhost:1420`. The Rust backend auto-recompiles on save; the React frontend hot-reloads via Vite HMR.

### No test suite

There are no automated tests in this project.

## Architecture

### Two-process model (Tauri)

| Layer | Language | Location | Role |
|-------|----------|----------|------|
| Frontend | TypeScript/React | `src/` | All UI and camera/ML logic |
| Backend | Rust | `src-tauri/src/` | Tauri shell, plugin wiring, OS integration |

The Rust backend is minimal — `lib.rs` just registers the notification and opener plugins and starts the app. **All application logic lives in the frontend.**

### Frontend (`src/App.tsx`)

The entire app is a single React component. Key areas:

- **MediaPipe bootstrap** — lazily loads `FaceLandmarker` from CDN (`MEDIAPIPE_WASM_URL`, `MEDIAPIPE_MODEL_URL` constants). Detection runs in `VIDEO` mode on each animation frame.
- **`detectAttention(landmarks)`** — the core heuristic. Computes a yaw score (nose horizontal deviation from eye midpoint), a pitch score (nose vertical deviation), and an eye-open ratio (eyelid distance / eye width). Returns `"attentive" | "distracted" | "away"`.
  - Thresholds: `maxYawScore = 0.18`, pitch range `[-0.28, 0.38]`, `minEyeOpenRatio = 0.12`
- **Timer state machine** — tracks `continuousAttentionMs`. A 30-second grace period (`GRACE_PERIOD_MS`) lets brief distractions not reset the timer. A 5-minute snooze (`SNOOZE_DURATION_MS`) prevents notification spam after one fires.
- **Notification** — calls `@tauri-apps/plugin-notification` with fallback to the browser Notification API, then `alert()`.

### Tauri configuration

- `src-tauri/tauri.conf.json` — window size, bundle ID (`com.yfengtech.eyeguard`), dev/build commands
- `src-tauri/capabilities/default.json` — grants `notification:default` and `opener:default` to the main window
- `src-tauri/Info.plist` — macOS camera usage description (required for camera permission prompt)

## Key constants (all in `src/App.tsx`)

| Constant | Value | Purpose |
|----------|-------|---------|
| `GRACE_PERIOD_MS` | 30 000 | Ignore brief look-aways before resetting timer |
| `SNOOZE_DURATION_MS` | 300 000 | Minimum gap between notifications |
| `DEFAULT_REMINDER_MINUTES` | 20 | Default session length before first alert |

## MediaPipe dependency note

`@mediapipe/tasks-vision` assets (WASM + model files) are loaded from CDN at runtime, not bundled. The URLs are hardcoded constants at the top of `App.tsx`. If the CDN is unavailable, detection will not initialize.
