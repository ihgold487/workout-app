import { estimateCardioCalories } from "./cardioWorkouts.js";

const EARTH_RADIUS_METERS = 6_371_000;
const METERS_PER_MILE = 1_609.344;
// This is deliberately above typical stationary GPS speed jitter (~1–2 mph),
// but comfortably below an ordinary walking pace.
const MINIMUM_MOVEMENT_SPEED_METERS_PER_SECOND = 0.9;

function asFiniteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function asPositiveNumber(value) {
  const number = asFiniteNumber(value);
  return number != null && number > 0 ? number : null;
}

function asIsoDate(value) {
  const date = new Date(value || "");
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function compactObject(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item != null)
  );
}

function normalizeSplitDistanceMiles(value) {
  const miles = asFiniteNumber(value);
  return miles === 0.5 || miles === 1 ? miles : 1;
}

function movingElapsedSecondsAt({ pauseIntervals, sampledAt, startedAt }) {
  const startedMs = Date.parse(startedAt || "");
  const sampledMs = Date.parse(sampledAt || "");
  if (!Number.isFinite(startedMs) || !Number.isFinite(sampledMs) || sampledMs < startedMs) return null;
  const pausedMilliseconds = pauseIntervals.reduce((total, interval) => {
    const pauseStartMs = Date.parse(interval?.startedAt || "");
    const pauseEndMs = Date.parse(interval?.endedAt || "");
    if (!Number.isFinite(pauseStartMs) || !Number.isFinite(pauseEndMs)) return total;
    const overlapStart = Math.max(startedMs, pauseStartMs);
    const overlapEnd = Math.min(sampledMs, pauseEndMs);
    return overlapEnd > overlapStart ? total + overlapEnd - overlapStart : total;
  }, 0);
  return Math.max(0, (sampledMs - startedMs - pausedMilliseconds) / 1000);
}

function createOutdoorSplits({ pauseIntervals, points, splitDistanceMiles, startedAt }) {
  const splitDistanceMeters = normalizeSplitDistanceMiles(splitDistanceMiles) * METERS_PER_MILE;
  const splits = [];
  let distanceMeters = 0;
  let nextSplitDistanceMeters = splitDistanceMeters;
  let lastSplitMovingElapsedSeconds = 0;

  points.forEach((point, index) => {
    const previous = points[index - 1];
    if (!previous) return;
    const segmentDistanceMeters = getOutdoorPointDistanceMeters(previous, point) || 0;
    if (segmentDistanceMeters <= 0) return;
    const previousMovingElapsedSeconds = movingElapsedSecondsAt({
      pauseIntervals,
      sampledAt: previous.sampledAt,
      startedAt,
    });
    const currentMovingElapsedSeconds = movingElapsedSecondsAt({
      pauseIntervals,
      sampledAt: point.sampledAt,
      startedAt,
    });
    if (previousMovingElapsedSeconds == null || currentMovingElapsedSeconds == null) return;

    while (distanceMeters + segmentDistanceMeters >= nextSplitDistanceMeters) {
      const ratio = (nextSplitDistanceMeters - distanceMeters) / segmentDistanceMeters;
      const splitMovingElapsedSeconds = previousMovingElapsedSeconds +
        (currentMovingElapsedSeconds - previousMovingElapsedSeconds) * ratio;
      const splitDurationSeconds = Math.max(0, splitMovingElapsedSeconds - lastSplitMovingElapsedSeconds);
      splits.push({
        distanceMiles: normalizeSplitDistanceMiles(splitDistanceMiles),
        elapsedSeconds: Math.round(splitDurationSeconds),
        paceSecondsPerMile: splitDurationSeconds > 0
          ? Math.round(splitDurationSeconds / normalizeSplitDistanceMiles(splitDistanceMiles))
          : null,
        splitNumber: splits.length + 1,
      });
      lastSplitMovingElapsedSeconds = splitMovingElapsedSeconds;
      nextSplitDistanceMeters += splitDistanceMeters;
    }
    distanceMeters += segmentDistanceMeters;
  });

  return splits;
}

function toRadians(degrees) {
  return degrees * Math.PI / 180;
}

export function getOutdoorPointDistanceMeters(left, right) {
  const leftLatitude = asFiniteNumber(left?.latitude);
  const leftLongitude = asFiniteNumber(left?.longitude);
  const rightLatitude = asFiniteNumber(right?.latitude);
  const rightLongitude = asFiniteNumber(right?.longitude);
  if ([leftLatitude, leftLongitude, rightLatitude, rightLongitude].some((value) => value == null)) {
    return null;
  }

  const latitudeDelta = toRadians(rightLatitude - leftLatitude);
  const longitudeDelta = toRadians(rightLongitude - leftLongitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(leftLatitude)) * Math.cos(toRadians(rightLatitude)) *
    Math.sin(longitudeDelta / 2) ** 2;
  return EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function normalizeOutdoorRoutePoints(points = []) {
  const normalized = points
    .map((point) => {
      const latitude = asFiniteNumber(point?.latitude);
      const longitude = asFiniteNumber(point?.longitude);
      const sampledAt = asIsoDate(point?.sampledAt || point?.timestamp);
      const horizontalAccuracyMeters = asFiniteNumber(point?.horizontalAccuracyMeters);
      if (latitude == null || longitude == null || !sampledAt ||
        (horizontalAccuracyMeters != null && (horizontalAccuracyMeters < 0 || horizontalAccuracyMeters > 65))) {
        return null;
      }

      return compactObject({
        altitudeMeters: asFiniteNumber(point?.altitudeMeters),
        courseDegrees: asFiniteNumber(point?.courseDegrees),
        horizontalAccuracyMeters,
        latitude,
        longitude,
        sampledAt,
        speedMetersPerSecond: asFiniteNumber(point?.speedMetersPerSecond),
        verticalAccuracyMeters: asFiniteNumber(point?.verticalAccuracyMeters),
      });
    })
    .filter(Boolean)
    .sort((left, right) => left.sampledAt.localeCompare(right.sampledAt));

  return normalized.reduce((kept, point) => {
    const previous = kept.at(-1);
    if (!previous) return [point];

    const intervalSeconds = (Date.parse(point.sampledAt) - Date.parse(previous.sampledAt)) / 1000;
    const distanceMeters = getOutdoorPointDistanceMeters(previous, point);
    const impliedSpeed = intervalSeconds > 0 && distanceMeters != null
      ? distanceMeters / intervalSeconds
      : null;
    const reportedSpeed = asFiniteNumber(point.speedMetersPerSecond);
    const movementSpeed = reportedSpeed != null && reportedSpeed >= 0
      ? reportedSpeed
      : impliedSpeed;
    const positionUncertaintyMeters = Math.max(
      10,
      (previous.horizontalAccuracyMeters || 0) + (point.horizontalAccuracyMeters || 0)
    );
    // Do not convert indoor/stationary GPS drift into an activity. A point has
    // to be both farther apart than the combined location uncertainty and have
    // a credible walking-or-faster speed reading.
    if (intervalSeconds <= 0 ||
      (distanceMeters != null && distanceMeters < positionUncertaintyMeters) ||
      movementSpeed == null || movementSpeed < MINIMUM_MOVEMENT_SPEED_METERS_PER_SECOND ||
      (impliedSpeed != null && impliedSpeed > 12)) {
      return kept;
    }

    return [...kept, point];
  }, []);
}

export function getOutdoorPauseDurationSeconds(pauseIntervals = [], endAt) {
  const endMs = Date.parse(endAt || "");
  return pauseIntervals.reduce((total, interval) => {
    const startedAt = Date.parse(interval?.startedAt || "");
    const endedAt = Date.parse(interval?.endedAt || "");
    const effectiveEnd = Number.isFinite(endedAt)
      ? endedAt
      : Number.isFinite(endMs) ? endMs : NaN;
    return Number.isFinite(startedAt) && Number.isFinite(effectiveEnd) && effectiveEnd > startedAt
      ? total + (effectiveEnd - startedAt) / 1000
      : total;
  }, 0);
}

export function summarizeOutdoorWorkout({ endAt, pauseIntervals = [], routePoints = [], splitDistanceMiles = 1, startedAt }) {
  const points = normalizeOutdoorRoutePoints(routePoints);
  const startedMs = Date.parse(startedAt || "");
  const endedMs = Date.parse(endAt || "");
  const durationSeconds = Number.isFinite(startedMs) && Number.isFinite(endedMs) && endedMs >= startedMs
    ? Math.round((endedMs - startedMs) / 1000)
    : null;
  const pausedSeconds = getOutdoorPauseDurationSeconds(pauseIntervals, endAt);
  const movingDurationSeconds = durationSeconds == null
    ? null
    : Math.max(0, Math.round(durationSeconds - pausedSeconds));

  let distanceMeters = 0;
  let elevationGainMeters = 0;
  let elevationLossMeters = 0;
  const samples = [];
  points.forEach((point, index) => {
    const previous = points[index - 1];
    const elapsedSeconds = Number.isFinite(startedMs)
      ? Math.max(0, (Date.parse(point.sampledAt) - startedMs) / 1000)
      : null;
    const segmentDistance = previous ? getOutdoorPointDistanceMeters(previous, point) || 0 : 0;
    distanceMeters += segmentDistance;
    const intervalSeconds = previous
      ? (Date.parse(point.sampledAt) - Date.parse(previous.sampledAt)) / 1000
      : null;
    const calculatedSpeed = intervalSeconds && intervalSeconds > 0
      ? segmentDistance / intervalSeconds
      : null;
    const speedMetersPerSecond = asPositiveNumber(point.speedMetersPerSecond) ?? calculatedSpeed;
    const elevationDelta = previous && point.altitudeMeters != null && previous.altitudeMeters != null
      ? point.altitudeMeters - previous.altitudeMeters
      : null;
    // Suppress small barometric/GPS altitude noise before calculating ascent.
    if (elevationDelta != null && Math.abs(elevationDelta) >= 3) {
      if (elevationDelta > 0) elevationGainMeters += elevationDelta;
      else elevationLossMeters += Math.abs(elevationDelta);
    }

    samples.push(compactObject({
      altitudeMeters: point.altitudeMeters,
      elapsedSeconds,
      sampledAt: point.sampledAt,
      speedMetersPerSecond,
    }));
  });

  const speeds = samples.map((sample) => sample.speedMetersPerSecond).filter((value) => value != null);
  const movingSecondsForAverage = movingDurationSeconds || durationSeconds;
  const averageSpeedMetersPerSecond = movingSecondsForAverage && distanceMeters > 0
    ? distanceMeters / movingSecondsForAverage
    : null;
  const normalizedSplitDistanceMiles = normalizeSplitDistanceMiles(splitDistanceMiles);
  return compactObject({
    averagePaceSecondsPerMile: averageSpeedMetersPerSecond
      ? Math.round(METERS_PER_MILE / averageSpeedMetersPerSecond)
      : null,
    averageSpeedMetersPerSecond,
    distanceMeters: distanceMeters > 0 ? distanceMeters : null,
    durationSeconds,
    elevationGainMeters: elevationGainMeters > 0 ? elevationGainMeters : null,
    elevationLossMeters: elevationLossMeters > 0 ? elevationLossMeters : null,
    maxSpeedMetersPerSecond: speeds.length > 0 ? Math.max(...speeds) : null,
    minimumMovingSpeedMetersPerSecond: speeds.length > 0 ? Math.min(...speeds) : null,
    movingDurationSeconds,
    samples,
    splitDistanceMiles: normalizedSplitDistanceMiles,
    splits: createOutdoorSplits({
      pauseIntervals,
      points,
      splitDistanceMiles: normalizedSplitDistanceMiles,
      startedAt,
    }),
  });
}

export function createOutdoorWorkoutLog({
  activityType,
  bodyWeightEntries = [],
  endAt,
  heartRateSamples = [],
  pauseIntervals = [],
  routePoints = [],
  splitDistanceMiles = 1,
  startedAt,
}) {
  const normalizedActivityType = activityType === "walk" ? "walk" : "run";
  const completedAt = asIsoDate(endAt) || new Date().toISOString();
  const normalizedStart = asIsoDate(startedAt) || completedAt;
  const normalizedEnd = asIsoDate(endAt) || completedAt;
  const normalizedPauses = pauseIntervals
    .map((interval) => compactObject({
      endedAt: asIsoDate(interval?.endedAt),
      startedAt: asIsoDate(interval?.startedAt),
    }))
    .filter((interval) => interval.startedAt);
  const normalizedPoints = normalizeOutdoorRoutePoints(routePoints);
  const summary = summarizeOutdoorWorkout({
    endAt: normalizedEnd,
    pauseIntervals: normalizedPauses,
    routePoints: normalizedPoints,
    splitDistanceMiles,
    startedAt: normalizedStart,
  });
  const normalizedHeartRate = heartRateSamples
    .map((sample) => ({
      beatsPerMinute: asPositiveNumber(sample?.beatsPerMinute),
      sampledAt: asIsoDate(sample?.sampledAt),
      sourceName: String(sample?.sourceName || "").trim() || null,
    }))
    .filter((sample) => sample.beatsPerMinute != null && sample.sampledAt)
    .sort((left, right) => left.sampledAt.localeCompare(right.sampledAt));
  const calorieEstimate = estimateCardioCalories({
    activityType: normalizedActivityType,
    averageSpeedMetersPerSecond: summary.averageSpeedMetersPerSecond,
    bodyWeightEntries,
    durationSeconds: summary.movingDurationSeconds || summary.durationSeconds,
  });

  return {
    completedAt,
    endedAt: normalizedEnd,
    exercise: { name: normalizedActivityType === "walk" ? "Outdoor Walk" : "Outdoor Run" },
    format: "outdoor",
    id: `outdoor-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    outdoor: {
      activityType: normalizedActivityType,
      pauseIntervals: normalizedPauses,
      routePoints: normalizedPoints,
      samples: summary.samples || [],
      splitDistanceMiles: summary.splitDistanceMiles,
    },
    results: {
      ...summary,
      ...(calorieEstimate ? {
        caloriesEstimated: true,
        calorieEstimateMethod: calorieEstimate.method,
        caloriesKilocalories: calorieEstimate.kilocalories,
      } : {}),
      ...(normalizedHeartRate.length > 0 ? { heartRate: { samples: normalizedHeartRate } } : {}),
    },
    startedAt: normalizedStart,
    templateId: null,
    templateName: normalizedActivityType === "walk" ? "Outdoor Walk" : "Outdoor Run",
  };
}
