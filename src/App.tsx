import { useEffect, useMemo, useRef, useState } from "react";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { detectAttention, formatDuration, type AttentionState } from "./detection";
import "./App.css";

type DetectorStatus = "idle" | "loading" | "running" | "error";

const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task";

const DEFAULT_GRACE_SECONDS = 30;
const DEFAULT_SNOOZE_SECONDS = 5 * 60;

async function notifyRest() {
  const title = "Time to rest your eyes";
  const body = "You've been looking at the screen for a while. Try focusing on something 20 feet away for at least 20 seconds.";

  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const permission = await requestPermission();
      granted = permission === "granted";
    }
    if (granted) {
      sendNotification({ title, body });
      return;
    }
  } catch {
    // Fall back to browser notification below.
  }

  if ("Notification" in window) {
    const permission = await Notification.requestPermission();
    if (permission === "granted") new Notification(title, { body });
  } else {
    alert(`${title}\n${body}`);
  }
}

function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(performance.now());
  const inattentiveRef = useRef(0);
  const lastReminderAtRef = useRef(0);

  const [status, setStatus] = useState<DetectorStatus>("idle");
  const [error, setError] = useState("");
  const [attention, setAttention] = useState<AttentionState>(() => detectAttention());
  const [attentiveSeconds, setAttentiveSeconds] = useState(0);
  const [reminderMinutes, setReminderMinutes] = useState(20);
  const [showCamera, setShowCamera] = useState(true);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const reminderSeconds = reminderMinutes * 60;

  async function loadCameras() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoDevices = devices.filter((d) => d.kind === "videoinput");
    setCameras(videoDevices);
    setSelectedCameraId((prev) => {
      if (prev && videoDevices.some((d) => d.deviceId === prev)) return prev;
      return videoDevices[0]?.deviceId ?? "";
    });
  }

  const progress = useMemo(
    () => Math.min(100, (attentiveSeconds / reminderSeconds) * 100),
    [attentiveSeconds, reminderSeconds],
  );

  async function start() {
    if (status === "loading" || status === "running") return;
    setStatus("loading");
    setError("");

    try {
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
      landmarkerRef.current = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numFaces: 1,
      });

      const videoConstraints: MediaTrackConstraints = { width: 960, height: 540 };
      if (selectedCameraId) videoConstraints.deviceId = { exact: selectedCameraId };
      else videoConstraints.facingMode = "user";
      const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      streamRef.current = stream;
      loadCameras();
      if (!videoRef.current) throw new Error("Video element not initialized");
      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      lastTickRef.current = performance.now();
      setStatus("running");
      loop();
    } catch (err) {
      console.error(err);
      setStatus("error");
      setError(err instanceof Error ? err.message : String(err));
      stopTracks();
    }
  }

  function stopTracks() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function stop() {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    stopTracks();
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    setStatus("idle");
  }

  function resetTimer() {
    inattentiveRef.current = 0;
    lastReminderAtRef.current = 0;
    setAttentiveSeconds(0);
  }

  function loop() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const landmarker = landmarkerRef.current;
    if (!video || !canvas || !landmarker) return;

    const now = performance.now();
    const dt = Math.min(1, (now - lastTickRef.current) / 1000);
    lastTickRef.current = now;

    let nextAttention = detectAttention();
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      const result = landmarker.detectForVideo(video, now);
      nextAttention = detectAttention(result.faceLandmarks[0]);
    }
    setAttention(nextAttention);

    setAttentiveSeconds((previous) => {
      if (nextAttention.attentive) {
        inattentiveRef.current = 0;
        const next = previous + dt;
        const reminderDue = next >= reminderSeconds;
        const snoozeElapsed =
          lastReminderAtRef.current === 0 || next - lastReminderAtRef.current >= DEFAULT_SNOOZE_SECONDS;
        if (reminderDue && snoozeElapsed) {
          lastReminderAtRef.current = next;
          notifyRest();
        }
        return next;
      }

      inattentiveRef.current += dt;
      if (inattentiveRef.current >= DEFAULT_GRACE_SECONDS) {
        lastReminderAtRef.current = 0;
        return 0;
      }
      return previous;
    });

    drawOverlay(canvas, video, nextAttention, showCamera);
    rafRef.current = requestAnimationFrame(loop);
  }

  useEffect(() => {
    loadCameras();
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="app-shell">
      <section className="hero">
        <div>
          <p className="eyebrow">Eye Guard Desktop · Tauri MVP</p>
          <h1>Smart Eye Care Reminder</h1>
          <p className="subtitle">Uses your local camera to detect continuous screen viewing and sends a system notification when it's time to rest. All processing is on-device — nothing is saved or uploaded.</p>
        </div>
        <div className={`status-pill ${attention.attentive ? "ok" : "warn"}`}>{status === "running" ? attention.reason : statusText(status)}</div>
      </section>

      <section className="dashboard">
        <div className="camera-card">
          <video ref={videoRef} className="hidden-video" playsInline muted />
          <canvas ref={canvasRef} width={960} height={540} />
        </div>

        <aside className="panel">
          <div className="metric">
            <span>Screen time</span>
            <strong>{formatDuration(attentiveSeconds)}</strong>
          </div>
          <div className="progress-track">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
          </div>
          <div className="grid">
            <div><span>Progress</span><b>{progress.toFixed(1)}%</b></div>
            <div><span>Face</span><b>{attention.present ? "Yes" : "No"}</b></div>
            <div><span>Yaw</span><b>{attention.yawScore.toFixed(2)}</b></div>
            <div><span>Pitch</span><b>{attention.pitchScore.toFixed(2)}</b></div>
            <div><span>Eye open</span><b>{attention.eyeOpenRatio.toFixed(2)}</b></div>
          </div>

          <label className="setting">
            Camera
            <select
              value={selectedCameraId}
              disabled={status === "loading" || status === "running"}
              onChange={(e) => setSelectedCameraId(e.currentTarget.value)}
            >
              {cameras.length === 0 && <option value="">Default camera</option>}
              {cameras.map((cam, i) => (
                <option key={cam.deviceId} value={cam.deviceId}>
                  {cam.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </label>

          <label className="setting">
            Reminder interval (minutes)
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={reminderMinutes}
              onChange={(event) => {
                setReminderMinutes(Number(event.currentTarget.value) || 20);
                resetTimer();
              }}
            />
          </label>

          <label className="toggle">
            <input type="checkbox" checked={showCamera} onChange={(event) => setShowCamera(event.currentTarget.checked)} />
            Show camera preview
          </label>

          <div className="actions">
            {status === "running" ? <button onClick={stop}>Stop</button> : <button onClick={start}>Start</button>}
            <button className="secondary" onClick={resetTimer}>Reset timer</button>
          </div>

          {error && <p className="error">{error}</p>}
          <p className="hint">Quick test: set the reminder to 0.2 minutes and look at the screen for ~12 seconds.</p>
        </aside>
      </section>
    </main>
  );
}

function statusText(status: DetectorStatus) {
  if (status === "idle") return "Idle";
  if (status === "loading") return "Loading model / camera…";
  if (status === "error") return "Failed to start";
  return "Running";
}

function drawOverlay(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  attention: AttentionState,
  showCamera: boolean,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (showCamera) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(7, 12, 24, 0.25)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = "#07101f";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.fillStyle = attention.attentive ? "#31d07f" : "#ffbf47";
  ctx.beginPath();
  ctx.arc(56, 56, 14, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "white";
  ctx.font = "600 34px system-ui, -apple-system, BlinkMacSystemFont";
  ctx.fillText(attention.reason, 88, 68);

  ctx.font = "22px system-ui, -apple-system, BlinkMacSystemFont";
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  ctx.fillText(`yaw ${attention.yawScore.toFixed(2)} · pitch ${attention.pitchScore.toFixed(2)} · eye ${attention.eyeOpenRatio.toFixed(2)}`, 88, 104);
  ctx.restore();
}

export default App;
