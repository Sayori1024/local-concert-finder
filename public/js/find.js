const browserId = getBrowserId();
const searchForm = document.getElementById('search-form');
const eventsList = document.getElementById('events-list');
const searchStatus = document.getElementById('search-status');
const savedEventsList = document.getElementById('saved-events');
const savedStatus = document.getElementById('saved-status');

let venueChart;
let eventMap;

function getBrowserId() {
  let id = localStorage.getItem('localConcertFinderBrowserId');

  if (!id) {
    id = `browser-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem('localConcertFinderBrowserId', id);
  }

  return id;
}

function createEventCard(event) {
  const card = document.createElement('article');
  card.className = 'event-card';

  if (event.image) {
    const image = document.createElement('img');
    image.src = event.image;
    image.alt = '';
    image.loading = 'lazy';
    card.appendChild(image);
  }

  const content = document.createElement('div');
  content.className = 'event-card-content';

  const name = document.createElement('h3');
  name.textContent = event.name;
  content.appendChild(name);

  const details = document.createElement('p');
  const dateTime = [event.date, event.time].filter(Boolean).join(' · ');
  const location = [event.venue, event.city, event.state].filter(Boolean).join(', ');
  details.textContent = [dateTime, location].filter(Boolean).join(' | ');
  content.appendChild(details);

  const actions = document.createElement('div');
  actions.className = 'event-actions';

  if (event.url) {
    const ticketLink = document.createElement('a');
    ticketLink.href = event.url;
    ticketLink.target = '_blank';
    ticketLink.rel = 'noopener noreferrer';
    ticketLink.textContent = 'Ticketmaster';
    actions.appendChild(ticketLink);
  }

  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.textContent = 'Save event';
  saveButton.addEventListener('click', () => saveEvent(event, saveButton));
  actions.appendChild(saveButton);

  content.appendChild(actions);
  card.appendChild(content);
  return card;
}

async function searchEvents(formData) {
  const parameters = new URLSearchParams();
  const city = formData.get('city').trim();
  const postalCode = formData.get('postalCode').trim();

  if (city) parameters.set('city', city);
  if (postalCode) parameters.set('postalCode', postalCode);
  if (formData.get('stateCode').trim()) {
    parameters.set('stateCode', formData.get('stateCode').trim().toUpperCase());
  }

  const startDate = formData.get('startDate');
  const endDate = formData.get('endDate');

  if (startDate) parameters.set('startDateTime', `${startDate}T00:00:00Z`);
  if (endDate) parameters.set('endDateTime', `${endDate}T23:59:59Z`);
  if (formData.get('classificationName').trim()) {
    parameters.set('classificationName', formData.get('classificationName').trim());
  }
  if (formData.get('keyword').trim()) {
    parameters.set('keyword', formData.get('keyword').trim());
  }

  if (!city && !postalCode) {
    searchStatus.textContent = 'Enter a city or ZIP code to search.';
    return;
  }

  if (startDate && endDate && startDate > endDate) {
    searchStatus.textContent = 'The end date must be on or after the start date.';
    return;
  }

  searchStatus.textContent = 'Searching for concerts…';
  eventsList.replaceChildren();

  try {
    const response = await fetch(`/api/events?${parameters.toString()}`);
    const events = await response.json();

    if (!response.ok) {
      throw new Error(events.message || 'The search could not be completed.');
    }

    if (events.length === 0) {
      searchStatus.textContent = 'No events matched this search.';
      updateSearchViews([]);
      return;
    }

    events.forEach((event) => eventsList.appendChild(createEventCard(event)));
    searchStatus.textContent = `${events.length} events found.`;
    updateSearchViews(events);
  } catch (error) {
    searchStatus.textContent = error.message;
    updateSearchViews([]);
  }
}

function updateSearchViews(events) {
  const venueCounts = {};
  events.forEach((event) => {
    const venue = event.venue || 'Venue not listed';
    venueCounts[venue] = (venueCounts[venue] || 0) + 1;
  });

  if (window.Chart) {
    if (venueChart) venueChart.destroy();
    venueChart = new Chart(document.getElementById('venue-chart'), {
      type: 'bar',
      data: {
        labels: Object.keys(venueCounts),
        datasets: [{ label: 'Events', data: Object.values(venueCounts), backgroundColor: '#2d6a5b' }],
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
      },
    });
  }

  if (!window.L) return;

  if (!eventMap) {
    eventMap = L.map('event-map').setView([38.9072, -77.0369], 10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(eventMap);
  }

  eventMap.eachLayer((layer) => {
    if (layer instanceof L.Marker) eventMap.removeLayer(layer);
  });

  const mappedEvents = events.filter((event) => event.latitude && event.longitude);
  mappedEvents.forEach((event) => {
    const popup = document.createElement('div');
    const eventName = document.createElement('strong');
    eventName.textContent = event.name;
    popup.appendChild(eventName);

    const venue = document.createElement('p');
    venue.textContent = event.venue;
    popup.appendChild(venue);

    L.marker([Number(event.latitude), Number(event.longitude)])
      .addTo(eventMap)
      .bindPopup(popup);
  });

  if (mappedEvents.length > 0) {
    const locations = mappedEvents.map((event) => [Number(event.latitude), Number(event.longitude)]);
    eventMap.fitBounds(locations, { padding: [24, 24], maxZoom: 12 });
  } else {
    eventMap.setView([38.9072, -77.0369], 10);
  }
}

async function saveEvent(event, button) {
  button.disabled = true;
  button.textContent = 'Saving…';

  try {
    const response = await fetch('/api/saved-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ browserId, event }),
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || 'The event could not be saved.');
    }

    button.textContent = 'Saved';
    await loadSavedEvents();
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Save event';
    savedStatus.textContent = error.message;
  }
}

async function loadSavedEvents() {
  try {
    const response = await fetch(`/api/saved-events?browserId=${encodeURIComponent(browserId)}`);
    const savedEvents = await response.json();

    if (!response.ok) {
      throw new Error(savedEvents.message || 'Saved events could not be loaded.');
    }

    savedEventsList.replaceChildren();
    savedEvents.forEach((event) => {
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = event.event_name;
      item.appendChild(title);

      const details = document.createElement('p');
      details.textContent = [event.event_date, event.venue].filter(Boolean).join(' | ');
      item.appendChild(details);

      if (event.event_url) {
        const link = document.createElement('a');
        link.href = event.event_url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'View on Ticketmaster';
        item.appendChild(link);
      }

      savedEventsList.appendChild(item);
    });

    savedStatus.textContent = savedEvents.length ? `${savedEvents.length} saved events.` : 'No saved events yet.';
  } catch (error) {
    savedStatus.textContent = error.message;
  }
}

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  searchEvents(new FormData(searchForm));
});

loadSavedEvents();
