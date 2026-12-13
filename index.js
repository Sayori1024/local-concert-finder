const express = require('express');
const bodyParser = require('body-parser');
const supabaseClient = require('@supabase/supabase-js');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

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
        message: result.fault?.faultstring || 'Ticketmaster could not complete the search.',
      });
    }

    const events = (result._embedded?.events || []).map((event) => {
      const venue = event._embedded?.venues?.[0] || {};
      const date = event.dates?.start || {};
      const image = event.images?.find((item) => item.ratio === '16_9') || event.images?.[0];

      return {
        id: event.id,
        name: event.name,
        date: date.localDate || '',
        time: date.localTime || '',
        venue: venue.name || '',
        city: venue.city?.name || '',
        state: venue.state?.stateCode || '',
        latitude: venue.location?.latitude || '',
        longitude: venue.location?.longitude || '',
        image: image?.url || '',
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
      .select('id, browser_id, event_id, event_name, event_date, venue, event_url')
      .eq('browser_id', browserId.trim())
      .order('id', { ascending: false });

    if (error) {
      console.error(`Supabase read error: ${JSON.stringify(error)}`);
      return res.status(500).json({ message: 'Could not retrieve saved events.' });
    }

    return res.json(data);
  } catch (error) {
    console.error('Supabase setup error:', error.message);
    return res.status(500).json({ message: error.message });
  }
});

app.post('/api/saved-events', async (req, res) => {
  const { browserId, event } = req.body;

  if (!browserId || !event?.id || !event?.name) {
    return res.status(400).json({ message: 'A browser ID and event are required.' });
  }

  try {
    const database = getSupabase();
    const { data, error } = await database
      .from('saved_events')
      .insert([
        {
          browser_id: browserId,
          event_id: event.id,
          event_name: event.name,
          event_date: event.date || null,
          venue: event.venue || '',
          event_url: event.url || '',
        },
      ])
      .select('id, browser_id, event_id, event_name, event_date, venue, event_url');

    if (error) {
      console.error(`Supabase write error: ${JSON.stringify(error)}`);
      return res.status(500).json({ message: 'Could not save this event.' });
    }

    return res.json(data);
  } catch (error) {
    console.error('Supabase setup error:', error.message);
    return res.status(500).json({ message: error.message });
  }
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Local Concert Finder is available on port ${port}`);
  });
}

module.exports = app;
