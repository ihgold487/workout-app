import { estimateCardioCalories, summarizeCardioHeartRateSamples } from "./cardioWorkouts.js";

const EARTH_RADIUS_METERS = 6_371_000;
const METERS_PER_MILE = 1_609.344;
// This is deliberately above typical stationary GPS speed jitter (~1–2 mph),
// but comfortably below an ordinary walking pace.
const MINIMUM_MOVEMENT_SPEED_METERS_PER_SECOND = 0.9;
const OUTDOOR_ELEVATION_METHOD = "median3-hysteresis";
const OUTDOOR_ELEVATION_VERSION = 1;
const MAXIMUM_VERTICAL_ACCURACY_METERS = 20;
const MINIMUM_ELEVATION_CHANGE_METERS = 3;
const INSIGNIFICANT_SPLIT_REMAINDER_METERS = 0.01;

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

  const lastPoint = points.at(-1);
  const finalMovingElapsedSeconds = lastPoint
    ? movingElapsedSecondsAt({ pauseIntervals, sampledAt: lastPoint.sampledAt, startedAt })
    : null;
  const completedDistanceMeters = splits.length * splitDistanceMeters;
  const partialDistanceMeters = Math.max(0, distanceMeters - completedDistanceMeters);
  if (
    partialDistanceMeters > INSIGNIFICANT_SPLIT_REMAINDER_METERS &&
    finalMovingElapsedSeconds != null
  ) {
    const partialDurationSeconds = Math.max(
      0,
      finalMovingElapsedSeconds - lastSplitMovingElapsedSeconds
    );
    const partialDistanceMiles = partialDistanceMeters / METERS_PER_MILE;
    splits.push({
      distanceMiles: partialDistanceMiles,
      elapsedSeconds: Math.round(partialDurationSeconds),
      isPartial: true,
      paceSecondsPerMile: partialDistanceMiles > 0 && partialDurationSeconds > 0
        ? Math.round(partialDurationSeconds / partialDistanceMiles)
        : null,
      splitNumber: splits.length + 1,
      targetDistanceMiles: normalizeSplitDistanceMiles(splitDistanceMiles),
    });
  }

  return splits;
}

function median(values = []) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function medianSmoothAltitudePoints(points = []) {
  const valid = points.filter((point) =>
    Number.isFinite(point?.altitudeMeters) &&
    (point.verticalAccuracyMeters == null ||
      (point.verticalAccuracyMeters >= 0 && point.verticalAccuracyMeters <= MAXIMUM_VERTICAL_ACCURACY_METERS))
  );

  return valid.map((point, index) => ({
    ...point,
    smoothedAltitudeMeters: median([
      valid[index - 1]?.altitudeMeters,
      point.altitudeMeters,
      valid[index + 1]?.altitudeMeters,
    ]),
  }));
}

// This deliberately uses a small median filter followed by a directional
// hysteresis threshold. Unlike the previous adjacent-point threshold, a
// sustained series of sub-threshold altitude changes can cross the threshold
// as one climb or descent, while small stationary oscillations remain ignored.
export function estimateOutdoorElevation(points = []) {
  const smoothed = medianSmoothAltitudePoints(points);
  const verticalAccuracyMedianMeters = median(
    smoothed.map((point) => point.verticalAccuracyMeters)
  );
  const thresholdMeters = Math.max(
    MINIMUM_ELEVATION_CHANGE_METERS,
    Math.min(MAXIMUM_VERTICAL_ACCURACY_METERS, verticalAccuracyMedianMeters || 0)
  );

  let elevationGainMeters = 0;
  let elevationLossMeters = 0;
  let anchor = smoothed[0]?.smoothedAltitudeMeters;
  let extreme = anchor;
  let direction = 0;

  for (const point of smoothed.slice(1)) {
    const altitude = point.smoothedAltitudeMeters;
    if (!Number.isFinite(anchor) || !Number.isFinite(extreme) || !Number.isFinite(altitude)) continue;

    if (direction >= 0) {
      if (altitude >= extreme) {
        extreme = altitude;
      } else if (extreme - altitude >= thresholdMeters) {
        if (extreme - anchor >= thresholdMeters) elevationGainMeters += extreme - anchor;
        anchor = extreme;
        extreme = altitude;
        direction = -1;
      }
    } else if (altitude <= extreme) {
      extreme = altitude;
    } else if (altitude - extreme >= thresholdMeters) {
      if (anchor - extreme >= thresholdMeters) elevationLossMeters += anchor - extreme;
      anchor = extreme;
      extreme = altitude;
      direction = 1;
    }

    if (direction === 0) {
      if (extreme - anchor >= thresholdMeters) direction = 1;
      else if (anchor - extreme >= thresholdMeters) direction = -1;
    }
  }

  if (Number.isFinite(anchor) && Number.isFinite(extreme)) {
    if (direction >= 0 && extreme - anchor >= thresholdMeters) {
      elevationGainMeters += extreme - anchor;
    } else if (direction < 0 && anchor - extreme >= thresholdMeters) {
      elevationLossMeters += anchor - extreme;
    }
  }

  return {
    elevationGainMeters: elevationGainMeters || null,
    elevationLossMeters: elevationLossMeters || null,
    metadata: {
      maximumVerticalAccuracyMeters: MAXIMUM_VERTICAL_ACCURACY_METERS,
      method: OUTDOOR_ELEVATION_METHOD,
      minimumDirectionalChangeMeters: MINIMUM_ELEVATION_CHANGE_METERS,
      smoothing: "median-3",
      version: OUTDOOR_ELEVATION_VERSION,
      ...(verticalAccuracyMedianMeters != null ? { verticalAccuracyMedianMeters } : {}),
    },
  };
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
  const elevation = estimateOutdoorElevation(points);
  const splits = createOutdoorSplits({
    pauseIntervals,
    points,
    splitDistanceMiles: normalizedSplitDistanceMiles,
    startedAt,
  });
  return compactObject({
    averagePaceSecondsPerMile: averageSpeedMetersPerSecond
      ? Math.round(METERS_PER_MILE / averageSpeedMetersPerSecond)
      : null,
    averageSpeedMetersPerSecond,
    distanceMeters: distanceMeters > 0 ? distanceMeters : null,
    durationSeconds,
    elevationCalculation: elevation.metadata,
    elevationGainMeters: elevation.elevationGainMeters,
    elevationLossMeters: elevation.elevationLossMeters,
    maxSpeedMetersPerSecond: speeds.length > 0 ? Math.max(...speeds) : null,
    minimumMovingSpeedMetersPerSecond: speeds.length > 0 ? Math.min(...speeds) : null,
    movingDurationSeconds,
    samples,
    splitDistanceMiles: normalizedSplitDistanceMiles,
    splits,
    // Half-mile selection is useful for pacing feedback, but it should not
    // hide the conventional full-mile view from the completed activity.
    mileSplits: normalizedSplitDistanceMiles === 1
      ? splits
      : createOutdoorSplits({
        pauseIntervals,
        points,
        splitDistanceMiles: 1,
        startedAt,
      }),
  });
}

export function createOutdoorWorkoutLog({
  activityType,
  bodyWeightEntries = [],
  endAt,
  heartRateSamples = [],
  heartRateDiagnostics = null,
  heartRateMetadata = null,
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
  const normalizedHeartRate = summarizeCardioHeartRateSamples(heartRateSamples, {
    endAt: normalizedEnd,
    startedAt: normalizedStart,
  });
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
      calorieEstimateMetadata: calorieEstimate.metadata,
      } : {}),
      ...(normalizedHeartRate || heartRateDiagnostics ? {
        heartRate: {
          ...(normalizedHeartRate || { samples: [] }),
          ...(heartRateMetadata && typeof heartRateMetadata === "object"
            ? { source: { ...(normalizedHeartRate?.source || {}), ...heartRateMetadata } }
            : {}),
          ...(heartRateDiagnostics ? { diagnostics: heartRateDiagnostics } : {}),
        },
      } : {}),
    },
    startedAt: normalizedStart,
    templateId: null,
    templateName: normalizedActivityType === "walk" ? "Outdoor Walk" : "Outdoor Run",
  };
}
