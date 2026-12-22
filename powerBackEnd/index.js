require("dotenv").config();
const express = require("express");
const cors = require("cors");
const cron = require("node-cron");
const NodeCache = require("node-cache");
const { formatDatesForApi } = require("./utils/dateFormatter");
const { parseData } = require("./utils/dataParser");

const app = express();

app.use(cors());
app.use(express.static("dist"));

const dataCache = new NodeCache({ stdTTL: 0 }); // 0 = no expiry

const apiKey = process.env.VITE_API_KEY;
if (!apiKey) {
  console.error("VITE_API_KEY is not set. Price data cannot be fetched.");
}

// ENTSO-E often takes 15-45 s to respond, so the timeout must be generous
const FETCH_TIMEOUT_MS = 60000;
const MAX_FETCH_ATTEMPTS = 2;
const RETRY_BASE_DELAY_MS = 2000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One attempt against the ENTSO-E API. Throws on any failure.
const fetchOnce = async () => {
  const [periodStart, periodEnd] = formatDatesForApi();

  const url = `https://web-api.tp.entsoe.eu/api?documentType=A44&out_Domain=10YFI-1--------U&in_Domain=10YFI-1--------U&periodStart=${periodStart}&periodEnd=${periodEnd}&securityToken=${apiKey}`;

  // Without a timeout a slow response can hang the request until Render's proxy gives up
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`API responded with status ${response.status}`);
  }

  const xmlData = await response.text();
  return parseData(xmlData);
};

// Which ENTSO-E attempt is running (0 = none). Exposed via /api/status so the
// frontend can tell users when the price provider is having trouble.
let currentAttempt = 0;

const fetchWithRetry = async () => {
  for (let attempt = 1; attempt <= MAX_FETCH_ATTEMPTS; attempt++) {
    currentAttempt = attempt;
    try {
      const parsedData = await fetchOnce();

      // Only update cache after a successful fetch and parse
      dataCache.set("priceData", parsedData);
      console.log(`Fetched ${parsedData.todaysPrices.hourly.length} hourly points for today`);
      return;
    } catch (err) {
      console.error(`Failed to fetch price data (attempt ${attempt}/${MAX_FETCH_ATTEMPTS}):`, err.message);
      if (attempt < MAX_FETCH_ATTEMPTS) {
        await sleep(RETRY_BASE_DELAY_MS * attempt);
      }
    }
  }
};

// Share a single in-flight fetch between the startup fetch, cron jobs and API requests,
// so a cold start doesn't fire several parallel requests at ENTSO-E.
let inFlightFetch = null;

const fetchData = () => {
  if (!apiKey) return Promise.resolve();

  if (!inFlightFetch) {
    inFlightFetch = fetchWithRetry().finally(() => {
      inFlightFetch = null;
      currentAttempt = 0;
    });
  }
  return inFlightFetch;
};

// Initial fetch on startup
fetchData();

cron.schedule(
  // Every day at 14:15, as new data is usually available by then
  "15 14 * * *",
  () => {
    fetchData();
  },
  {
    scheduled: true,
    timezone: "Europe/Helsinki",
  }
);

// Day changes: drop today's data and promote tomorrow's to today
cron.schedule(
  "0 0 * * *",
  () => {
    const cachedData = dataCache.get("priceData");
    // Only shift if tomorrow's prices were actually fetched, otherwise today would end up empty
    if (!cachedData || !cachedData.tomorrowsPrices?.hourly?.length) {
      fetchData();
    } else {
      const shiftedData = {
        ...cachedData,
        todaysPrices: cachedData.tomorrowsPrices,
        tomorrowsPrices: { hourly: [], quarterly: [] },
      };
      dataCache.set("priceData", shiftedData);
      console.log("Shifted data for new day");
    }
  },
  {
    scheduled: true,
    timezone: "Europe/Helsinki",
  }
);

// Lets the frontend show a notice when the first ENTSO-E attempt has failed
app.get("/api/status", (req, res) => {
  res.json({ attempt: currentAttempt });
});

// If data is not in cache, fetch it on demand
app.get("/api", async (req, res) => {
  const cachedData = dataCache.get("priceData");

  if (cachedData) {
    res.json(cachedData);
  } else {
    await fetchData();
    const freshData = dataCache.get("priceData");
    if (freshData) {
      res.json(freshData);
    } else {
      res.status(503).json({ error: "Price data unavailable" });
    }
  }
});

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
