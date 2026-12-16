const express = require('express');
const bodyParser = require('body-parser');
const supabaseClient = require('@supabase/supabase-js');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
const port = process.env.PORT || 3000;
const savedFields = 'id, browser_id, event_id, event_name, event_date, venue, event_url';

app.use(bodyParser.json());
app.use(express.static(__dirname + '/public'));

let supabase;

function getSupabase() {
  if (supabase) {
    return supabase;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY.');
  }

  supabase = supabaseClient.createClient(supabaseUrl, supabaseKey);
  return supabase;
}

app.get('/', (req, res) => {
  res.sendFile('index.html', { root: __dirname + '/public' });
});

app.get('/api/events', async (req, res) => {
  const apiKey = process.env.TICKETMASTER_API_KEY;

  if (!apiKey) {
    return res.status(500).json({ message: 'Ticketmaster is not configured.' });
  }

  const searchParameters = new URLSearchParams();
  const allowedParameters = [
    'city',
    'stateCode',
    'postalCode',
    'startDateTime',
    'endDateTime',
    'localStartDateTime',
    'classificationName',
    'keyword',
    'size',
    'sort',
  ];

  allowedParameters.forEach((parameter) => {
    const value = req.query[parameter];
    if (typeof value === 'string' && value.trim()) {
      searchParameters.set(parameter, value.trim());
    }
  });

  if (!searchParameters.has('city') && !searchParameters.has('postalCode')) {
    return res.status(400).json({ message: 'Enter a city or ZIP code to search.' });
  }

  searchParameters.set('countryCode', 'US');
  searchParameters.set('segmentName', 'Music');
  searchParameters.set('size', searchParameters.get('size') || '20');
  searchParameters.set('sort', searchParameters.get('sort') || 'date,asc');
  searchParameters.set('apikey', apiKey);

  try {
    const response = await fetch(
      `https://app.ticketmaster.com/discovery/v2/events.json?${searchParameters.toString()}`
    );
    const result = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        message: 'Ticketmaster could not finish the search.',
      });
    }

    const results = result._embedded || {};
    const events = (results.events || []).map((event) => {
      const embedded = event._embedded || {};
      const venues = embedded.venues || [];
      const venue = venues[0] || {};
      const dates = event.dates || {};
      const date = dates.start || {};
      const images = event.images || [];
      const image = images[0] || {};
      const city = venue.city || {};
      const state = venue.state || {};
      const location = venue.location || {};

      return {
        id: event.id,
        name: event.name,
        date: date.localDate || '',
        time: date.localTime || '',
        venue: venue.name || '',
        city: city.name || '',
        state: state.stateCode || '',
        latitude: location.latitude || '',
        longitude: location.longitude || '',
        image: image.url || '',
        url: event.url || '',
      };
    });

    return res.json(events);
  } catch (error) {
    console.error('Ticketmaster request failed:', error.message);
    return res.status(502).json({ message: 'Could not reach Ticketmaster.' });
  }
});

app.get('/api/saved-events', async (req, res) => {
  const browserId = req.query.browserId;

  if (typeof browserId !== 'string' || !browserId.trim()) {
    return res.status(400).json({ message: 'A browser ID is required.' });
  }

  try {
    const database = getSupabase();
    const { data, error } = await database
      .from('saved_events')
      .select(savedFields)
      .eq('browser_id', browserId.trim())
      .order('id', { ascending: false });

    if (error) {
      console.error(`Supabase read error: ${JSON.stringify(error)}`);
      return res.status(500).json({ message: 'Could not load your saved shows.' });
    }

    return res.json(data);
  } catch (error) {
    console.error('Supabase setup error:', error.message);
    return res.status(500).json({ message: 'Could not load your saved shows.' });
  }
});

app.post('/api/saved-events', async (req, res) => {
  const { browserId, event } = req.body || {};

  if (typeof browserId !== 'string' || !browserId.trim() || !event ||
      typeof event.id !== 'string' || !event.id.trim() ||
      typeof event.name !== 'string' || !event.name.trim()) {
    return res.status(400).json({ message: 'Missing browser ID or show details.' });
  }

  let eventUrl = '';
  if (typeof event.url === 'string' && event.url.startsWith('https://')) {
    eventUrl = event.url;
  }

  try {
    const database = getSupabase();
    const { data, error } = await database
      .from('saved_events')
      .insert([
        {
          browser_id: browserId.trim(),
          event_id: event.id.trim(),
          event_name: event.name.trim(),
          event_date: event.date || null,
          venue: event.venue || '',
          event_url: eventUrl,
        },
      ])
      .select(savedFields);

    if (error) {
      console.error(`Supabase write error: ${JSON.stringify(error)}`);
      return res.status(500).json({ message: 'Could not save this show.' });
    }

    return res.json(data);
  } catch (error) {
    console.error('Supabase setup error:', error.message);
    return res.status(500).json({ message: 'Could not save this show.' });
  }
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Local Concert Finder is available on port ${port}`);
  });
}

module.exports = app;
