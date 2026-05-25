const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let locations = [];
let observations = [];
let nextLocationId = 1;
let nextObservationId = 1;

app.post('/api/locations', (req, res) => {
  const { latitude, name } = req.body;
  const location = {
    id: nextLocationId++,
    latitude,
    name: name || `位置 ${latitude}°`,
    created_at: new Date().toISOString()
  };
  locations.push(location);
  res.json(location);
});

app.get('/api/locations', (req, res) => {
  const sorted = [...locations].sort((a, b) => 
    new Date(b.created_at) - new Date(a.created_at)
  );
  res.json(sorted);
});

app.post('/api/observations', (req, res) => {
  const { location_id, sun_altitude, sun_azimuth, observation_time } = req.body;
  const observation = {
    id: nextObservationId++,
    location_id,
    sun_altitude,
    sun_azimuth,
    observation_time,
    created_at: new Date().toISOString()
  };
  observations.push(observation);
  res.json({ id: observation.id });
});

app.get('/api/observations', (req, res) => {
  const sorted = [...observations]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 50)
    .map(obs => {
      const location = locations.find(l => l.id === obs.location_id);
      return {
        ...obs,
        latitude: location ? location.latitude : null,
        location_name: location ? location.name : '未知位置'
      };
    });
  res.json(sorted);
});

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});