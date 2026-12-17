let cachedWeather = null;
let cachedCity = null;
let cachedAt = 0;

function iconForCondition(desc) {
  const d = String(desc || "").toLowerCase();
  if (d.includes("thunder") || d.includes("storm")) return "⛈";
  if (d.includes("rain") || d.includes("drizzle") || d.includes("shower")) return "🌧";
  if (d.includes("snow") || d.includes("sleet") || d.includes("ice")) return "❄";
  if (d.includes("fog") || d.includes("mist") || d.includes("haze")) return "🌫";
  if (d.includes("cloud") || d.includes("overcast")) return "☁";
  if (d.includes("partly") || d.includes("sun")) return "⛅";
  return "☀";
}

async function fetchWeather(city = "", force = false) {
  const cleanCity = String(city || "").trim();
  const now = Date.now();
  if (!force && cachedWeather && cachedCity === cleanCity && now - cachedAt < 10 * 60 * 1000) {
    return cachedWeather;
  }
  try {
    const target = cleanCity ? encodeURIComponent(cleanCity) : "";
    const res = await fetch(`https://wttr.in/${target}?format=j1`, {
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const cur = json.current_condition?.[0];
    const area = json.nearest_area?.[0];
    const desc = cur?.weatherDesc?.[0]?.value || "Clear";
    const result = {
      ok: true,
      temp_c: cur?.temp_C ?? "--",
      feels_c: cur?.FeelsLikeC ?? "--",
      desc,
      icon: iconForCondition(desc),
      humidity: cur?.humidity ?? "--",
      wind_kmph: cur?.windspeedKmph ?? "--",
      city: cleanCity || area?.areaName?.[0]?.value || "Local",
    };
    cachedWeather = result;
    cachedCity = cleanCity;
    cachedAt = now;
    return result;
  } catch {
    return {
      ok: false,
      temp_c: "--",
      feels_c: "--",
      desc: "Offline",
      icon: "☁",
      humidity: "--",
      wind_kmph: "--",
      city: cleanCity || "Local",
    };
  }
}

module.exports = { fetchWeather };
