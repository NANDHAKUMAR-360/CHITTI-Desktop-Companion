export const WEATHER_CATEGORIES = Object.freeze({
  CLEAR: 'CLEAR',
  MAINLY_CLEAR: 'MAINLY_CLEAR',
  PARTLY_CLOUDY: 'PARTLY_CLOUDY',
  OVERCAST: 'OVERCAST',
  FOG: 'FOG',
  DRIZZLE: 'DRIZZLE',
  RAIN: 'RAIN',
  SNOW: 'SNOW',
  THUNDERSTORM: 'THUNDERSTORM',
  UNKNOWN: 'UNKNOWN'
});

/**
 * Maps an Open-Meteo WMO weather_code integer to a canonical condition label and icon category.
 * Matches server companionContext.js / deviceService.js and chitti_ai.ino 1:1.
 */
export function classifyWmoCode(rawCode) {
  const code = typeof rawCode === 'number' && Number.isFinite(rawCode) ? Math.trunc(rawCode) : null;
  if (code === null || code < 0) {
    return { code: null, condition: 'Unknown', category: WEATHER_CATEGORIES.UNKNOWN };
  }
  if (code === 0) {
    return { code, condition: 'Clear sky', category: WEATHER_CATEGORIES.CLEAR };
  }
  if (code === 1) {
    return { code, condition: 'Mainly clear', category: WEATHER_CATEGORIES.MAINLY_CLEAR };
  }
  if (code === 2) {
    return { code, condition: 'Partly cloudy', category: WEATHER_CATEGORIES.PARTLY_CLOUDY };
  }
  if (code === 3) {
    return { code, condition: 'Overcast', category: WEATHER_CATEGORIES.OVERCAST };
  }
  if (code === 45 || code === 48) {
    return { code, condition: 'Foggy', category: WEATHER_CATEGORIES.FOG };
  }
  if (code >= 51 && code <= 57) {
    return { code, condition: 'Drizzle', category: WEATHER_CATEGORIES.DRIZZLE };
  }
  if (code >= 61 && code <= 67) {
    return { code, condition: 'Rain', category: WEATHER_CATEGORIES.RAIN };
  }
  if (code >= 71 && code <= 77) {
    return { code, condition: 'Snow', category: WEATHER_CATEGORIES.SNOW };
  }
  if (code >= 80 && code <= 82) {
    return { code, condition: 'Showers', category: WEATHER_CATEGORIES.RAIN };
  }
  if (code === 85 || code === 86) {
    return { code, condition: 'Snow showers', category: WEATHER_CATEGORIES.SNOW };
  }
  if (code >= 95 && code <= 99) {
    return { code, condition: 'Thunderstorm', category: WEATHER_CATEGORIES.THUNDERSTORM };
  }
  return { code, condition: 'Cloudy', category: WEATHER_CATEGORIES.OVERCAST };
}

export function describeWmoCode(rawCode) {
  return classifyWmoCode(rawCode).condition;
}
