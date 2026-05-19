# Eye Guard Desktop

A cross-platform desktop app that uses your local camera and [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) face tracking to detect how long you've been looking at the screen, then sends a system notification when it's time to rest your eyes.

All camera processing runs entirely on-device — no video is saved or uploaded.

## Features

- Detects continuous screen attention via facial landmark analysis (yaw, pitch, eye-open ratio)
- Configurable reminder interval (default: 20 minutes)
- 30-second grace period before resetting the timer on distraction
- 5-minute snooze between repeat notifications
- Optional live camera preview with overlay
- Works offline after the first run — MediaPipe WASM and model files are loaded from CDN on first launch

## Tech Stack

- **Frontend:** React 19 + TypeScript + Vite
- **Desktop shell:** Tauri 2 (Rust)
- **Face detection:** MediaPipe FaceLandmarker (`@mediapipe/tasks-vision`)
- **Notifications:** `@tauri-apps/plugin-notification`

## Prerequisites

- [Node.js](https://nodejs.org/) 18+
- [Rust](https://rustup.rs/) (stable toolchain)
- [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform (WebView2 on Windows, Xcode CLT on macOS)

## Development

```bash
npm install
npm run tauri dev
```

This starts the Vite dev server on port 1420 and opens the Tauri window. The React frontend hot-reloads; the Rust backend recompiles on save.

On first launch macOS will prompt for camera access. If the dialog does not appear, grant access manually under **System Settings → Privacy & Security → Camera**.

## Building

```bash
npm run tauri build
```

Produces a platform-native installer in `src-tauri/target/release/bundle/` (`.dmg` / `.app` on macOS, installer on Windows).

## How Detection Works

Each animation frame, MediaPipe FaceLandmarker returns 468 facial landmarks. Three heuristic scores are computed:

| Score | What it measures | Threshold |
|-------|-----------------|-----------|
| **Yaw** | Horizontal head turn (nose vs. eye midpoint) | `±0.18` |
| **Pitch** | Vertical head tilt (nose vs. eye–mouth midpoint) | `−0.28` to `+0.38` |
| **Eye open ratio** | Eyelid gap / eye width | `> 0.12` |

If any score exceeds its threshold the frame is marked inattentive. After 30 seconds of continuous inattention the screen-time timer resets. When the timer reaches the configured reminder interval a system notification fires.

> These are heuristic estimates, not medical-grade eye tracking. Accuracy may be affected by camera angle, lighting, and glasses glare.

## Quick Test

Set the reminder interval to **0.2 minutes** and look directly at the screen for ~12 seconds to trigger a notification without waiting 20 minutes.

## Project Status

MVP — all application logic lives in `src/App.tsx`. Planned features: threshold calibration UI, menu bar / tray persistence, launch-at-login, daily stats, persisted settings.
