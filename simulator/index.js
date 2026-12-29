'use strict';
require('dotenv').config();
const mqtt = require('mqtt');
const readline = require('readline');
const url = process.env.MQTT_URL || 'mqtt://127.0.0.1:1883';
const configs = [
  { id: 'sim-esp32-01', name: 'Bancada principal', group: 'Grupo Alfa', board: 'ESP32', remote: true },
  { id: 'sim-s3-02', name: 'Estação de sensores', group: 'Grupo Beta', board: 'ESP32-S3', remote: false },
  { id: 'sim-esp32-03', name: 'Experimento digital', group: 'Grupo Gama', board: 'ESP32', remote: false }
];
const devices = configs.map(config => {
  const base = `circuitlab/v1/devices/${config.id}`;
  const client = mqtt.connect(url, { clientId: `circuitlab-${config.id}`, username: process.env.MQTT_USERNAME || undefined, password: process.env.MQTT_PASSWORD || undefined, reconnectPeriod: 2000, will: { topic: `${base}/status`, payload: JSON.stringify({ status: 'offline' }), qos: 1, retain: true } });
  const d = { ...config, base, client, values: { led: false, button: false, temperature: 24.1 }, paused: false };
  const publish = (kind, data, retain = false) => { if (client.connected) client.publish(`${base}/${kind}`, JSON.stringify(data), { qos: 1, retain }); };
  d.state = requestId => publish('state', { values: d.values, ...(requestId ? { requestId } : {}) }, true);
  client.on('connect', () => { console.log(`${config.id} conectado`); client.subscribe(`${base}/command`, { qos: 1 }); publish('meta', { name: config.name, group: config.group, board: config.board, components: [{ id: 'led', name: 'LED principal', type: 'led', controllable: config.remote }, { id: 'button', name: 'Botão', type: 'button' }, { id: 'temperature', name: 'Temperatura', type: 'temperature', unit: '°C' }] }, true); publish('status', { status: 'online' }, true); d.state(); });
  client.on('message', (_topic, payload) => { try { const cmd = JSON.parse(payload); if (config.remote && cmd.component === 'led' && typeof cmd.value === 'boolean' && typeof cmd.requestId === 'string' && cmd.requestId.length <= 100) { d.values.led = cmd.value; d.state(cmd.requestId); console.log(`${config.id}: LED ${cmd.value ? 'aceso' : 'apagado'} (comando)`); } } catch { /* ignore invalid command */ } });
  client.on('error', err => console.error(`${config.id}: ${err.message}`));
  d.publish = publish; return d;
});
setInterval(() => devices.forEach(d => { if (d.client.connected) d.publish('heartbeat', { status: 'online' }); }), 15000);
setInterval(() => devices.forEach(d => { if (d.client.connected) { d.values.temperature = Math.round((22 + Math.random() * 5) * 10) / 10; d.state(); } }), 12000);
console.log('Comandos: list | led <1-3> | button <1-3> | off <1-3> | on <1-3> | quit');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
rl.on('line', line => { const [action, number] = line.trim().split(/\s+/); const d = devices[Number(number) - 1]; if (action === 'list') return devices.forEach((x,i) => console.log(`${i+1}: ${x.id} (${x.client.connected ? 'online' : 'offline'})`)); if (action === 'quit') return shutdown(); if (!d) return console.log('Informe um dispositivo de 1 a 3.'); if (action === 'off') { d.paused = true; d.client.end(true, {}, () => console.log(`${d.id} desconectado (LWT)`)); } else if (action === 'on') { if (d.paused) { d.paused = false; d.client.reconnect(); } } else if (action === 'led' || action === 'button') { d.values[action] = !d.values[action]; d.state(); console.log(`${d.id}: ${action} = ${d.values[action]}`); } else console.log('Comando desconhecido.'); });
function shutdown() { devices.forEach(d => { if (d.client.connected) { d.publish('status', { status: 'offline' }, true); d.client.end(); } }); rl.close(); setTimeout(() => process.exit(0), 300); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
