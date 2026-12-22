import { useState, useEffect } from 'react';
import PriceClockface from './components/PriceClockface';
//import WeatherWidget from "./components/weatherWidget";
import { fetchData } from './utils/api';

const RETRY_DELAYS_MS = [2000, 4000, 8000];

const App = () => {
  const [dataToDisplay, setDataToDisplay] = useState([]);
  const [todaysPrices, setTodaysPrices] = useState([]);
  const [tomorrowsPrices, setTomorrowsPrices] = useState([]);
  const [showTomorrow, setShowTomorrow] = useState(false);
  const [dayButtonDisabled, setDayButtonDisabled] = useState(true);
  const [now, setNow] = useState(new Date().getHours());
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [reloadKey, setReloadKey] = useState(0);

  const [dates, setDates] = useState([]);

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date().getHours()), 60000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const todaysDate = new Date().toLocaleString('fi-FI', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    const tomorrowsDate = new Date(
      new Date().getTime() + 24 * 60 * 60 * 1000,
    ).toLocaleString('fi-FI', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    setDates([todaysDate, tomorrowsDate]);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const fetchAndSetData = async () => {
      setStatus('loading');

      // The backend may still be waking up on Render's free tier, so retry before giving up
      for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        try {
          const data = await fetchData();
          if (cancelled) return;

          const todaysData = data.todaysPrices;
          setTodaysPrices(todaysData);

          // wont show tomorrow button if there is not enough data
          if (data.tomorrowsPrices?.hourly?.length > 6) {
            setTomorrowsPrices(data.tomorrowsPrices);
          }

          setDataToDisplay(todaysData);
          setStatus('ready');
          return;
        } catch {
          if (cancelled) return;
          if (attempt < RETRY_DELAYS_MS.length) {
            await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
            if (cancelled) return;
          }
        }
      }

      setStatus('error');
    };

    fetchAndSetData();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (tomorrowsPrices.hourly?.length > 1) {
      setDayButtonDisabled(false);
    } else {
      setDayButtonDisabled(true);
    }
  }, [tomorrowsPrices]);

  useEffect(() => {
    if (showTomorrow) {
      setDataToDisplay(tomorrowsPrices);
    } else {
      setDataToDisplay(todaysPrices);
    }
  }, [showTomorrow, todaysPrices, tomorrowsPrices]);

  return (
    <div className="container">
      <div className="header">
        <div className="header-item left">
          {' '}
          {/* <WeatherWidget data={dataToDisplay} /> */}
        </div>

        <div className="header-item mid">
          <div className="daySelector">
            <h1 className="title">
              {showTomorrow ? 'Sähkö huomenna' : 'Sähkö tänään'}
            </h1>
          </div>
        </div>

        <div className="header-item right">
          <button
            className="dayToggle"
            id="dayToggle"
            disabled={dayButtonDisabled}
            onClick={() => setShowTomorrow(!showTomorrow)}
          >
            {showTomorrow ? 'Hinta tänään' : 'Huomisen hinnat'}
          </button>
          <p className="buttonInfo">Huomisen hinnat päivittyvät noin klo 14</p>
        </div>
      </div>

      <div className="content">
        <div className="dateInfo">
          <p>{dates[showTomorrow ? 1 : 0]}</p>
        </div>
        {status === 'loading' && (
          <p className="statusMessage">Ladataan hintoja…</p>
        )}
        {status === 'error' && (
          <div className="statusMessage">
            <p>Hintojen lataus epäonnistui.</p>
            <button
              className="dayToggle"
              onClick={() => setReloadKey(k => k + 1)}
            >
              Yritä uudelleen
            </button>
          </div>
        )}
        <PriceClockface
          prices={dataToDisplay.hourly?.map(p => p.price) ?? []}
          quarters={dataToDisplay.quarterly?.map(p => p.price) ?? []}
          now={now}
        />
      </div>
      <div className="footer">© Sähkö tänään {new Date().getFullYear()}</div>
    </div>
  );
};

export default App;
