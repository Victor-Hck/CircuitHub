'use strict';
const $ = id => document.getElementById(id);
const socket = io(); let state = { devices: [], broker: false }, connected = false, loaded = false;
const pending = new Set(); let errorTimer;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function message(text, error = false) { const n = $('notice'); n.textContent = text; n.className = `notice${error ? ' error' : ''}`; n.hidden = false; clearTimeout(errorTimer); if (error) errorTimer = setTimeout(render, 6000); }
// Preserve existing elements (and focus) while applying only changed text and attributes.
function syncNode(current, next) {
  if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName) {
    current.replaceWith(next.cloneNode(true));
    return;
  }
  if (current.nodeType === Node.TEXT_NODE) {
    if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
    return;
  }
  if (current.nodeType !== Node.ELEMENT_NODE) return;
  for (const attr of [...current.attributes]) if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
  for (const attr of next.attributes) if (current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
  const oldChildren = [...current.childNodes], newChildren = [...next.childNodes];
  for (let i = 0; i < Math.max(oldChildren.length, newChildren.length); i++) {
    if (!oldChildren[i]) current.appendChild(newChildren[i].cloneNode(true));
    else if (!newChildren[i]) oldChildren[i].remove();
    else syncNode(oldChildren[i], newChildren[i]);
  }
}
function updateCards(html) {
  const container = $('cards'), template = document.createElement('template');
  template.innerHTML = html;
  const existing = new Map([...container.children].map(card => [card.dataset.deviceId, card]));
  const wanted = new Set();
  [...template.content.children].forEach((next, index) => {
    const id = next.dataset.deviceId;
    wanted.add(id);
    let card = existing.get(id);
    if (card) syncNode(card, next);
    else card = next;
    if (container.children[index] !== card) container.insertBefore(card, container.children[index] || null);
  });
  for (const [id, card] of existing) if (!wanted.has(id)) card.remove();
}
function render() {
  const devices = state.devices; const online = devices.filter(d => d.online).length;
  $('total').textContent = devices.length; $('online').textContent = online; $('offline').textContent = devices.length - online;
  $('leds').textContent = devices.reduce((n,d) => n + d.components.filter(c => c.type === 'led' && d.states[c.id] === true).length, 0);
  $('server-dot').className = connected ? 'ok' : 'bad'; $('server-label').textContent = connected ? 'Servidor conectado' : 'Servidor desconectado';
  $('broker-dot').className = state.broker && connected ? 'ok' : 'bad'; $('broker-label').textContent = state.broker && connected ? 'MQTT conectado' : 'MQTT desconectado';
  $('notice').hidden = true; if (!connected) message('Conexão com o servidor perdida. Tentando reconectar...'); else if (!state.broker) message('Broker MQTT indisponível. Os dados exibidos podem estar desatualizados.');
  const query = $('search').value.trim().toLocaleLowerCase('pt-BR'), filter = $('status').value;
  const shown = devices.filter(d => (!query || `${d.name} ${d.group} ${d.id}`.toLocaleLowerCase('pt-BR').includes(query)) && (filter === 'all' || (filter === 'online') === d.online));
  $('count').textContent = shown.length;
  updateCards(shown.map(d => `<article class="card" data-device-id="${esc(d.id)}"><div class="card-head"><div class="device-title"><div class="device-icon">▦</div><div><h3>${esc(d.name)}</h3><p>${esc(d.group)}</p></div></div><span class="badge ${d.online ? '' : 'off'}">● ${d.online ? 'Online' : 'Offline'}</span></div><div class="card-body"><div class="meta"><span>${esc(d.board)}</span><span>ID: ${esc(d.id)}</span></div><div class="label">COMPONENTES · ${d.components.length}</div>${d.components.length ? d.components.map(c => { const v = d.states[c.id]; const led = c.type === 'led'; const display = v === undefined ? 'Aguardando' : typeof v === 'boolean' ? (led ? (v ? 'Aceso' : 'Apagado') : (v ? 'Ativo' : 'Inativo')) : `${v}${c.unit ? ' ' + c.unit : ''}`; const key = `${d.id}/${c.id}`; return `<div class="component">${led ? `<span class="bulb ${v === true ? 'on' : ''}"></span>` : '<span class="device-icon" style="width:25px;height:25px;font-size:13px">⌁</span>'}<span class="component-name">${esc(c.name)}</span><span class="component-value">${esc(display)}</span>${c.controllable ? `<button class="switch ${v === true ? 'on' : ''}" data-device="${esc(d.id)}" data-component="${esc(c.id)}" data-value="${v !== true}" aria-label="Alternar ${esc(c.name)}" aria-pressed="${v === true}" ${!d.online || !state.broker || !connected || pending.has(key) || typeof v !== 'boolean' ? 'disabled' : ''}></button>` : ''}</div>`; }).join('') : '<p>Nenhum componente informado.</p>'}</div><div class="card-foot">◷ &nbsp; Última comunicação: ${d.lastSeen ? esc(new Date(d.lastSeen).toLocaleString('pt-BR')) : 'ainda não recebida'}</div></article>`).join(''));
  $('empty').hidden = shown.length > 0;
  if (!shown.length) $('empty').innerHTML = !loaded ? '<div class="empty-icon">⌁</div><h3>Conectando ao laboratório...</h3><p>Aguarde enquanto buscamos os dispositivos.</p>' : devices.length ? '<div class="empty-icon">⌕</div><h3>Nenhum resultado encontrado</h3><p>Tente ajustar a busca ou o filtro.</p>' : '<div class="empty-icon">⌁</div><h3>Nenhum dispositivo por aqui</h3><p>Conecte um ESP32 ou inicie o simulador para começar.</p>';
}
socket.on('connect', () => { connected = true; render(); }); socket.on('disconnect', () => { connected = false; render(); }); socket.on('snapshot', data => { state = data; loaded = true; render(); });
$('cards').addEventListener('click', event => { const b = event.target.closest('button[data-device]'); if (!b) return; const key = `${b.dataset.device}/${b.dataset.component}`; pending.add(key); render(); socket.timeout(7000).emit('command', { device: b.dataset.device, component: b.dataset.component, value: b.dataset.value === 'true' }, (err, response) => { pending.delete(key); render(); if (err || !response?.ok) message(response?.error || 'Tempo de resposta esgotado.', true); }); });
$('search').addEventListener('input', render); $('status').addEventListener('change', render);
const theme = localStorage.getItem('circuitlab-theme'); if (theme === 'dark') document.body.classList.add('dark');
$('theme').addEventListener('click', () => { document.body.classList.toggle('dark'); localStorage.setItem('circuitlab-theme', document.body.classList.contains('dark') ? 'dark' : 'light'); });
render();
