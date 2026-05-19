import { describe, it, expect } from "vitest";
import { formatDuration, distance, average, detectAttention, type Landmark } from "./detection";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeLandmarks(overrides: Record<number, { x: number; y: number }>): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 468 }, () => ({ x: 0, y: 0 }));
  for (const [idx, val] of Object.entries(overrides)) {
    lm[Number(idx)] = val;
  }
  return lm;
}

// Neutral face: nose centred, head level, eyes open.
const NEUTRAL_OVERRIDES: Record<number, { x: number; y: number }> = {
  1:   { x: 0.5,  y: 0.55 },  // nose
  33:  { x: 0.3,  y: 0.4  },  // leftEyeOuter
  133: { x: 0.4,  y: 0.4  },  // leftEyeInner
  362: { x: 0.6,  y: 0.4  },  // rightEyeInner
  263: { x: 0.7,  y: 0.4  },  // rightEyeOuter
  159: { x: 0.35, y: 0.385 }, // leftEyeTop
  145: { x: 0.35, y: 0.415 }, // leftEyeBottom
  386: { x: 0.65, y: 0.385 }, // rightEyeTop
  374: { x: 0.65, y: 0.415 }, // rightEyeBottom
  61:  { x: 0.4,  y: 0.7  },  // mouthLeft
  291: { x: 0.6,  y: 0.7  },  // mouthRight
};

// ---------------------------------------------------------------------------
// formatDuration
// ---------------------------------------------------------------------------

describe("formatDuration", () => {
  it("formats zero as 00:00", () => {
    expect(formatDuration(0)).toBe("00:00");
  });

  it("clamps negative values to 00:00", () => {
    expect(formatDuration(-5)).toBe("00:00");
  });

  it("formats seconds only", () => {
    expect(formatDuration(45)).toBe("00:45");
  });

  it("formats minutes and seconds", () => {
    expect(formatDuration(65)).toBe("01:05");
  });

  it("floors fractional seconds", () => {
    expect(formatDuration(59.9)).toBe("00:59");
  });

  it("handles values >= 60 minutes", () => {
    expect(formatDuration(3600)).toBe("60:00");
  });
});

// ---------------------------------------------------------------------------
// distance
// ---------------------------------------------------------------------------

describe("distance", () => {
  it("returns 0 for identical points", () => {
    expect(distance({ x: 1, y: 1 }, { x: 1, y: 1 })).toBe(0);
  });

  it("computes a 3-4-5 right triangle", () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBeCloseTo(5);
  });

  it("is symmetric", () => {
    const a = { x: 0.3, y: 0.7 };
    const b = { x: 0.8, y: 0.2 };
    expect(distance(a, b)).toBeCloseTo(distance(b, a));
  });
});

// ---------------------------------------------------------------------------
// average
// ---------------------------------------------------------------------------

describe("average", () => {
  it("returns the single element for a one-element array", () => {
    expect(average([7])).toBe(7);
  });

  it("returns the mean of multiple values", () => {
    expect(average([1, 2, 3])).toBeCloseTo(2);
  });

  it("handles floating point values", () => {
    expect(average([0.1, 0.2, 0.3])).toBeCloseTo(0.2);
  });
});

// ---------------------------------------------------------------------------
// detectAttention
// ---------------------------------------------------------------------------

describe("detectAttention", () => {
  it("returns not-present when called with no arguments", () => {
    const result = detectAttention();
    expect(result.present).toBe(false);
    expect(result.attentive).toBe(false);
    expect(result.reason).toBe("No face detected");
  });

  it("returns not-present for an empty landmark array", () => {
    const result = detectAttention([]);
    expect(result.present).toBe(false);
    expect(result.attentive).toBe(false);
  });

  it("detects a neutral face as attentive", () => {
    const result = detectAttention(makeLandmarks(NEUTRAL_OVERRIDES));
    expect(result.present).toBe(true);
    expect(result.attentive).toBe(true);
    expect(result.reason).toBe("Looking at screen");
    expect(Math.abs(result.yawScore)).toBeLessThan(0.18);
    expect(result.eyeOpenRatio).toBeGreaterThan(0.12);
  });

  it("detects eyes closed or blocked", () => {
    // Collapse eyelids to the same position so eyeOpenRatio ≈ 0.
    const result = detectAttention(
      makeLandmarks({
        ...NEUTRAL_OVERRIDES,
        159: { x: 0.35, y: 0.4 }, // leftEyeTop  = leftEyeBottom
        145: { x: 0.35, y: 0.4 }, // leftEyeBottom
        386: { x: 0.65, y: 0.4 }, // rightEyeTop = rightEyeBottom
        374: { x: 0.65, y: 0.4 },
      }),
    );
    expect(result.attentive).toBe(false);
    expect(result.reason).toBe("Eyes closed or blocked");
    expect(result.eyeOpenRatio).toBeLessThan(0.12);
  });

  it("detects head turned horizontally (yaw)", () => {
    // Move nose right so yawScore > 0.18.
    // faceWidth = 0.4, so nose.x = 0.5 + 0.2*0.4 = 0.58 → yawScore = 0.2
    const result = detectAttention(
      makeLandmarks({ ...NEUTRAL_OVERRIDES, 1: { x: 0.58, y: 0.55 } }),
    );
    expect(result.attentive).toBe(false);
    expect(result.reason).toBe("Head turned away");
    expect(Math.abs(result.yawScore)).toBeGreaterThan(0.18);
  });

  it("detects head turned left as well (negative yaw)", () => {
    const result = detectAttention(
      makeLandmarks({ ...NEUTRAL_OVERRIDES, 1: { x: 0.42, y: 0.55 } }),
    );
    expect(result.attentive).toBe(false);
    expect(result.reason).toBe("Head turned away");
  });

  it("detects head tilted down (pitch too high)", () => {
    // verticalAnchor = 0.3; nose.y=0.72 → pitchScore ≈ 0.57 > 0.38
    const result = detectAttention(
      makeLandmarks({ ...NEUTRAL_OVERRIDES, 1: { x: 0.5, y: 0.72 } }),
    );
    expect(result.attentive).toBe(false);
    expect(result.reason).toBe("Head tilted too far");
    expect(result.pitchScore).toBeGreaterThan(0.38);
  });

  it("detects head tilted up (pitch too low)", () => {
    // nose.y=0.35 → pitchScore ≈ -0.67 < -0.28
    const result = detectAttention(
      makeLandmarks({ ...NEUTRAL_OVERRIDES, 1: { x: 0.5, y: 0.35 } }),
    );
    expect(result.attentive).toBe(false);
    expect(result.reason).toBe("Head tilted too far");
    expect(result.pitchScore).toBeLessThan(-0.28);
  });

  it("eye-closed check takes priority over yaw", () => {
    // Both eyes closed AND head turned — should report eyes, not yaw.
    const result = detectAttention(
      makeLandmarks({
        ...NEUTRAL_OVERRIDES,
        1:   { x: 0.58, y: 0.55 }, // yaw > 0.18
        159: { x: 0.35, y: 0.4  }, // eyes closed
        145: { x: 0.35, y: 0.4  },
        386: { x: 0.65, y: 0.4  },
        374: { x: 0.65, y: 0.4  },
      }),
    );
    expect(result.reason).toBe("Eyes closed or blocked");
  });
});
