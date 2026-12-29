'use strict';
require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const mqtt = require('mqtt');
const { Server } = require('socket.io');
const { randomUUID } = require('crypto');
const { Store, ID } = require('./store');
function createApp(options = {}) {
  const store = new Store(options.staleMs || Number(process.env.STALE_MS) || 90000);
  const timeout = options.commandTimeout || Number(process.env.COMMAND_TIMEOUT_MS) || 5000;
  const app = express(); const server = http.createServer(app); const io = new Server(server);
  const client = mqtt.connect(options.mqttUrl || process.env.MQTT_URL || 'mqtt://127.0.0.1:1883', { username: process.env.MQTT_USERNAME || undefined, password: process.env.MQTT_PASSWORD || undefined, reconnectPeriod: 2000 });
  const pending = new Map(); let broker = false;
  const snapshot = () => ({ devices: store.list(), broker });
  const broadcast = () => io.emit('snapshot', snapshot());
  app.use(express.static(path.join(__dirname, '../frontend')));
  app.get('/api/state', (_req, res) => res.json(snapshot()));
  client.on('connect', () => { broker = true; client.subscribe('circuitlab/v1/devices/+/+', { qos: 1 }); broadcast(); });
  client.on('offline', () => { broker = false; broadcast(); });
  client.on('error', err => { console.error('MQTT:', err.message); });
  client.on('message', (topic, message, packet) => {
    const result = store.ingest(topic, message, Date.now(), packet.retain);
    if (!result) return;
    if (result.kind === 'state' && result.data.requestId) {
      const p = pending.get(result.data.requestId);
      if (p && p.device === result.id && Object.hasOwn(result.data.values, p.component) && result.data.values[p.component] === p.value) { clearTimeout(p.timer); pending.delete(result.data.requestId); p.reply({ ok: true }); }
    }
    broadcast();
  });
  io.on('connection', socket => {
    socket.emit('snapshot', snapshot());
    socket.on('command', (input, callback) => {
      const reply = typeof callback === 'function' ? callback : () => {};
      if (!input || typeof input !== 'object' || !ID.test(input.device || '') || !ID.test(input.component || '') || typeof input.value !== 'boolean') return reply({ ok: false, error: 'Comando inválido.' });
      const d = store.get(input.device); const c = d?.components.find(c => c.id === input.component);
      if (!broker || !d?.online || !c?.controllable || c.type !== 'led') return reply({ ok: false, error: 'Dispositivo indisponível ou controle não permitido.' });
      if ([...pending.values()].some(p => p.device === input.device && p.component === input.component)) return reply({ ok: false, error: 'Já existe um comando pendente.' });
      const requestId = randomUUID();
      const timer = setTimeout(() => { pending.delete(requestId); reply({ ok: false, error: 'O dispositivo não confirmou o comando.' }); }, timeout);
      pending.set(requestId, { timer, reply, device: input.device, component: input.component, value: input.value });
      client.publish(`circuitlab/v1/devices/${input.device}/command`, JSON.stringify({ requestId, component: input.component, value: input.value }), { qos: 1 }, err => { if (err && pending.has(requestId)) { clearTimeout(timer); pending.delete(requestId); reply({ ok: false, error: 'Falha ao enviar comando.' }); } });
    });
  });
  const interval = setInterval(broadcast, 5000); interval.unref();
  function close() { clearInterval(interval); for (const p of pending.values()) clearTimeout(p.timer); pending.clear(); client.end(true); io.close(); }
  return { app, server, client, store, close };
}
if (require.main === module) { const instance = createApp(); const port = Number(process.env.PORT) || 3000; instance.server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`CircuitLab em http://localhost:${port}`)); }
module.exports = { createApp };
