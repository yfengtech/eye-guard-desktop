export interface Landmark {
  x: number;
  y: number;
  z?: number;
}

export type AttentionState = {
  present: boolean;
  attentive: boolean;
  reason: string;
  yawScore: number;
  pitchScore: number;
  eyeOpenRatio: number;
};

const MAX_YAW_SCORE = 0.18;
const MIN_PITCH_SCORE = -0.28;
const MAX_PITCH_SCORE = 0.38;
const MIN_EYE_OPEN_RATIO = 0.12;

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export function distance(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function average(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function detectAttention(landmarks?: Landmark[]): AttentionState {
  if (!landmarks?.length) {
    return { present: false, attentive: false, reason: "No face detected", yawScore: 0, pitchScore: 0, eyeOpenRatio: 0 };
  }

  // MediaPipe FaceMesh indices.
  const nose = landmarks[1];
  const leftEyeOuter = landmarks[33];
  const leftEyeInner = landmarks[133];
  const rightEyeInner = landmarks[362];
  const rightEyeOuter = landmarks[263];
  const leftEyeTop = landmarks[159];
  const leftEyeBottom = landmarks[145];
  const rightEyeTop = landmarks[386];
  const rightEyeBottom = landmarks[374];
  const mouthLeft = landmarks[61];
  const mouthRight = landmarks[291];

  const faceCenterX = average([
    leftEyeOuter.x, leftEyeInner.x, rightEyeInner.x, rightEyeOuter.x,
    mouthLeft.x, mouthRight.x,
  ]);
  const eyeCenterY = average([leftEyeOuter.y, leftEyeInner.y, rightEyeInner.y, rightEyeOuter.y]);
  const mouthCenterY = average([mouthLeft.y, mouthRight.y]);
  const faceWidth = Math.max(0.001, distance(leftEyeOuter, rightEyeOuter));
  const verticalAnchor = Math.max(0.001, mouthCenterY - eyeCenterY);

  // Scores are normalized heuristics, not real degrees.
  const yawScore = (nose.x - faceCenterX) / faceWidth;
  const pitchScore = (nose.y - average([eyeCenterY, mouthCenterY])) / verticalAnchor;

  const leftEyeRatio = distance(leftEyeTop, leftEyeBottom) / Math.max(0.001, distance(leftEyeOuter, leftEyeInner));
  const rightEyeRatio = distance(rightEyeTop, rightEyeBottom) / Math.max(0.001, distance(rightEyeInner, rightEyeOuter));
  const eyeOpenRatio = average([leftEyeRatio, rightEyeRatio]);

  if (eyeOpenRatio < MIN_EYE_OPEN_RATIO) {
    return { present: true, attentive: false, reason: "Eyes closed or blocked", yawScore, pitchScore, eyeOpenRatio };
  }
  if (Math.abs(yawScore) > MAX_YAW_SCORE) {
    return { present: true, attentive: false, reason: "Head turned away", yawScore, pitchScore, eyeOpenRatio };
  }
  if (pitchScore < MIN_PITCH_SCORE || pitchScore > MAX_PITCH_SCORE) {
    return { present: true, attentive: false, reason: "Head tilted too far", yawScore, pitchScore, eyeOpenRatio };
  }

  return { present: true, attentive: true, reason: "Looking at screen", yawScore, pitchScore, eyeOpenRatio };
}
