export const weatherOptions = ['Auto', 'Clear', 'Cloudy', 'Rain', 'Snow'] as const;
export type Weather = (typeof weatherOptions)[number];

export type Climate = {
  phase: 'Dawn' | 'Day' | 'Dusk' | 'Night';
  season: 'Spring' | 'Summer' | 'Autumn' | 'Winter';
  weather: Exclude<Weather, 'Auto'>;
};

export function villageClimate(date: Date, weather: Weather, rain: boolean): Climate {
  const hour = date.getHours();
  const month = date.getMonth();
  const phase = hour < 5 || hour >= 20 ? 'Night' : hour < 8 ? 'Dawn' : hour < 17 ? 'Day' : 'Dusk';
  const season = month < 2 || month === 11 ? 'Winter' : month < 5 ? 'Spring' : month < 8 ? 'Summer' : 'Autumn';
  if (weather !== 'Auto') return { phase, season, weather };
  if (rain) return { phase, season, weather: 'Rain' };

  // Shift the four-hour forecast each local day, independent of elapsed time and DST.
  const slot = (date.getDate() + month + Math.floor(hour / 4)) % 6;
  const showers = season === 'Winter' ? 'Snow' : 'Rain';
  return { phase, season, weather: slot === 0 ? showers : slot === 1 || slot === 5 ? 'Cloudy' : 'Clear' };
}
