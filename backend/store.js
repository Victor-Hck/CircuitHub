'use strict';
const ID = /^(?!(?:__proto__|constructor|prototype)$)[A-Za-z0-9_-]{1,48}$/;
const text = (x, max = 100) => typeof x === 'string' && x.length > 0 && x.length <= max;
const value = x => typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)) || (typeof x === 'string' && x.length <= 200);
class Store {
  constructor(staleMs = 90000) { this.devices = new Map(); this.staleMs = staleMs; }
  ingest(topic, payload, now = Date.now(), retained = false) {
    const match = /^circuitlab\/v1\/devices\/([A-Za-z0-9_-]{1,48})\/(meta|status|state|heartbeat)$/.exec(topic);
    if (!match || !ID.test(match[1]) || payload.length > 32768) return false;
    let data; try { data = JSON.parse(payload.toString()); } catch { return false; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const [, id, kind] = match;
    let d = this.devices.get(id);
    if (kind === 'meta') {
      if (!text(data.name) || !text(data.group) || !text(data.board, 48) || !Array.isArray(data.components) || data.components.length > 64) return false;
      const seen = new Set();
      for (const c of data.components) {
        if (!c || (typeof c.id !== 'string' || !ID.test(c.id)) || seen.has(c.id) || !text(c.name) || !text(c.type, 32) || (c.unit !== undefined && (typeof c.unit !== 'string' || c.unit.length > 24)) || (c.controllable !== undefined && typeof c.controllable !== 'boolean') || (c.controllable && c.type !== 'led')) return false;
        seen.add(c.id);
      }
      d ||= { id, states: {}, lastSeen: null, status: 'offline' };
      d.name = data.name; d.group = data.group; d.board = data.board;
      d.components = data.components.map(c => ({ id: c.id, name: c.name, type: c.type, unit: c.unit || '', controllable: c.controllable === true }));
      for (const key of Object.keys(d.states)) if (!seen.has(key)) delete d.states[key];
      this.devices.set(id, d);
    } else {
      // Retained messages can arrive before metadata: retain valid state/status until registration arrives.
      d ||= { id, states: {}, lastSeen: null, status: 'offline' };
      if (kind === 'status') { if (!['online', 'offline'].includes(data.status)) return false; d.status = data.status; if (data.status === 'online') d.lastSeen = now; }
      if (kind === 'heartbeat') { if (data.status !== 'online') return false; d.status = 'online'; d.lastSeen = now; }
      if (kind === 'state') {
        if (!data.values || typeof data.values !== 'object' || Array.isArray(data.values) || Object.keys(data.values).length > 64 || Object.entries(data.values).some(([k, v]) => !ID.test(k) || !value(v))) return false;
        if (data.requestId !== undefined && !text(data.requestId, 100)) return false;
        Object.assign(d.states, data.values);
        // Retained state must not imply a live device.
      }
      this.devices.set(id, d);
    }
    if (!retained && (kind === 'state' || kind === 'meta') && d.status === 'online') d.lastSeen = now;
    return { id, kind, data };
  }
  list(now = Date.now()) { return [...this.devices.values()].filter(d => d.name).map(d => ({ ...d, online: d.status === 'online' && d.lastSeen !== null && now - d.lastSeen <= this.staleMs })).sort((a,b) => a.name.localeCompare(b.name)); }
  get(id) { return this.list().find(d => d.id === id); }
}
module.exports = { Store, ID };
