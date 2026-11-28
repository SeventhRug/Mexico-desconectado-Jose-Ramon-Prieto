/* México desconectado — visualización de datos (ENDUTIH 2024).
   Fuente única de cifras: datos_2024.csv. El mismo CSV se incluye en
   index.html únicamente como respaldo para abrir el sitio sin servidor. */
(() => {
  'use strict';

  const CSV_FILE = 'datos_2024.csv';
  const COLOR = { high: '#54d8d1', mid: '#efbf64', low: '#f1847c' };
  const GLOW = { high: '#54d8d14b', mid: '#efbf644b', low: '#f1847c4b' };
  const LABEL = { high: 'Conectividad alta', mid: 'Conectividad intermedia', low: 'Conectividad baja' };
  const $ = (selector) => document.querySelector(selector);
  const ui = {
    grid: $('#waves-grid'), results: $('#results-note'), empty: $('#empty-state'),
    search: $('#search-states'), sort: $('#sort-states'),
    overlay: $('#details-overlay'), backdrop: $('#drawer-backdrop'),
    panel: $('#details-panel'), close: $('#close-drawer'),
    detailWave: $('#detail-wave-stage'), detailState: $('#detail-state'),
    detailValue: $('#detail-value'), detailCategory: $('#detail-category'),
    detailContext: $('#detail-context'), detailYear: $('#detail-year'),
    detailHeight: $('#detail-height'), detailCount: $('#detail-count'),
    previous: $('#prev-state'), next: $('#next-state')
  };
  let records = [];
  let activeFilter = 'all';
  let displayed = [];
  let selected = null;
  let priorFocus = null;

  /** Interpreta un CSV estándar con comillas y campos que puedan contener comas. */
  function parseCSV(source) {
    const rows = [];
    let field = '', current = [], quoted = false;
    source = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (quoted) {
        if (c === '"' && source[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') { quoted = false; }
        else { field += c; }
      } else if (c === '"') { quoted = true; }
      else if (c === ',') { current.push(field); field = ''; }
      else if (c === '\n') { current.push(field); if (current.some(v => v.trim() !== '')) rows.push(current); current = []; field = ''; }
      else { field += c; }
    }
    if (field.length || current.length) { current.push(field); if (current.some(v => v.trim() !== '')) rows.push(current); }
    if (!rows.length) throw new Error('CSV vacío');
    const headers = rows.shift().map(h => h.trim());
    const required = ['Estado', 'Hogares_con_internet_Pct', 'Anio', 'Altura_barra_PX'];
    const missing = required.filter(h => !headers.includes(h));
    if (missing.length) throw new Error('Faltan columnas del CSV: ' + missing.join(', '));
    return rows.map((row, index) => {
      const raw = Object.fromEntries(headers.map((h, j) => [h, (row[j] ?? '').trim()]));
      const pct = Number(raw.Hogares_con_internet_Pct);
      const height = Number(raw.Altura_barra_PX);
      const year = Number(raw.Anio);
      if (!raw.Estado || !Number.isFinite(pct) || !Number.isFinite(height) || !Number.isInteger(year)) {
        throw new Error(`Registro incompleto o incorrecto en la fila ${index + 2}`);
      }
      return { state: raw.Estado, pct, height, year, originalIndex: index };
    });
  }

  function validateRecords(data) {
    if (data.length !== 32) throw new Error(`Se esperaban 32 estados y el CSV contiene ${data.length}.`);
    const names = new Set(data.map(d => d.state.toLocaleLowerCase('es-MX')));
    if (names.size !== 32) throw new Error('Hay estados duplicados en el CSV.');
    const maxPct = Math.max(...data.map(d => d.pct));
    const maxHeight = Math.max(...data.map(d => d.height));
    for (const d of data) {
      if (d.year !== 2024 || d.pct < 0 || d.pct > 100 || d.height < 0) {
        throw new Error(`Dato fuera de rango o año diferente de 2024: ${d.state}`);
      }
      const expected = maxHeight * d.pct / maxPct;
      if (Math.abs(d.height - expected) > 0.02) {
        throw new Error(`Altura inconsistente con la escala para ${d.state}: ${d.height}`);
      }
    }
  }

  function category(d) {
    return d.pct >= 80 ? 'high' : d.pct >= 60 ? 'mid' : 'low';
  }
  function pctLabel(n) { return Number(n).toFixed(1) + '%'; }
  function normalize(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX'); }
  function formatIndex(i) { return String(i + 1).padStart(2, '0'); }

  async function loadSourceCSV() {
    // En una web publicada lee el CSV externo. Al abrir index.html directamente,
    // usa los mismos registros incrustados para evitar las restricciones file://.
    if (location.protocol !== 'file:') {
      try {
        const response = await fetch(CSV_FILE, { cache: 'no-store' });
        if (!response.ok) throw new Error('No se pudo leer el CSV externo');
        return await response.text();
      } catch (error) {
        console.warn('Usando la copia local del CSV:', error.message);
      }
    }
    return document.getElementById('csv-embedded').textContent.trim();
  }

  function drawSummary() {
    const sorted = [...records].sort((a, b) => b.pct - a.pct);
    const max = sorted[0].pct;
    const min = sorted[sorted.length - 1].pct;
    const topStates = sorted.filter(d => d.pct === max).map(d => d.state).join(' y ');
    const lowStates = sorted.filter(d => d.pct === min).map(d => d.state).join(' y ');
    $('#stat-max').textContent = pctLabel(max);
    $('#stat-max-name').textContent = `Mayor porcentaje: ${topStates}`;
    $('#stat-min').textContent = pctLabel(min);
    $('#stat-min-name').textContent = `Menor porcentaje: ${lowStates}`;
    $('#stat-gap').textContent = (max - min).toFixed(1) + ' pp';
    $('#count-all').textContent = records.length;
    for (const c of ['high', 'mid', 'low']) {
      $('#count-' + c).textContent = records.filter(d => category(d) === c).length;
    }
  }

  function createWave(d, delay = 0) {
    const cat = category(d);
    const visual = document.createElement('div');
    visual.className = 'wave-visual';
    visual.setAttribute('aria-hidden', 'true');
    const maximum = Math.max(...records.map(r => r.height));
    // El diámetro exterior es lineal respecto a Altura_barra_PX.
    // El contenedor de referencia siempre representa el máximo del CSV;
    // solo cambia el diámetro de las ondas de cada estado, sin escalas artificiales.
    const proportion = d.height / maximum;
    visual.style.setProperty('--wave-diameter', (proportion * 100).toFixed(7) + '%');
    visual.dataset.proportion = proportion.toFixed(7);
    visual.style.setProperty('--signal', COLOR[cat]);
    visual.style.setProperty('--signal-glow', GLOW[cat]);
    visual.style.setProperty('--delay', delay + 'ms');
    for (let i = 0; i < 5; i++) {
      const ring = document.createElement('span');
      ring.className = 'wave-ring';
      visual.append(ring);
    }
    const core = document.createElement('span');
    core.className = 'wave-core';
    visual.append(core);
    const reference = document.createElement('span');
    reference.className = 'wave-reference';
    reference.title = `Circunferencia de referencia: máximo de ${pctLabel(Math.max(...records.map(r => r.pct)))} en el CSV. Onda interior: ${d.state}, ${pctLabel(d.pct)}.`;
    reference.append(visual);
    return reference;
  }

  function createCard(d, index) {
    const cat = category(d);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'signal-card';
    card.style.setProperty('--signal', COLOR[cat]);
    card.style.setProperty('--signal-glow', GLOW[cat]);
    card.setAttribute('aria-label', `Abrir detalle: ${d.state}, ${pctLabel(d.pct)} de hogares con internet en ${d.year}`);
    const n = document.createElement('span'); n.className = 'signal-index'; n.textContent = `SEÑAL ${formatIndex(index)}`;
    const stage = document.createElement('span'); stage.className = 'wave-stage'; stage.append(createWave(d, Math.min(index, 12) * 55));
    const text = document.createElement('span'); text.className = 'signal-text';
    const state = document.createElement('span'); state.className = 'signal-state'; state.textContent = d.state;
    const value = document.createElement('span'); value.className = 'signal-pct'; value.textContent = pctLabel(d.pct);
    const subtitle = document.createElement('span'); subtitle.className = 'signal-subtitle'; subtitle.textContent = 'hogares con internet';
    const maximumPct = Math.max(...records.map(r => r.pct));
    const comparison = document.createElement('span'); comparison.className = 'signal-comparison';
    const distance = Math.round((maximumPct - d.pct) * 10) / 10;
    comparison.textContent = distance < 0.05 ? 'Mayor porcentaje registrado' : `${distance.toFixed(1)} pp por debajo del máximo`;
    text.append(state, value, subtitle, comparison);
    card.append(n, stage, text);
    card.addEventListener('click', () => openDetails(d));
    return card;
  }

  function dataToShow() {
    const q = normalize(ui.search.value.trim());
    const sort = ui.sort.value;
    const list = records.filter(d => (activeFilter === 'all' || category(d) === activeFilter) && normalize(d.state).includes(q));
    if (sort === 'desc') list.sort((a, b) => b.pct - a.pct || a.originalIndex - b.originalIndex);
    else if (sort === 'asc') list.sort((a, b) => a.pct - b.pct || a.originalIndex - b.originalIndex);
    else list.sort((a, b) => a.state.localeCompare(b.state, 'es'));
    return list;
  }

  function renderSignals() {
    displayed = dataToShow();
    const cards = displayed.map((d, i) => createCard(d, i));
    ui.grid.replaceChildren(...cards);
    ui.grid.setAttribute('aria-busy', 'false');
    ui.empty.hidden = displayed.length !== 0;
    ui.results.textContent = `Mostrando ${displayed.length} de ${records.length} entidades`;
  }

  function fillDetails(d) {
    selected = d;
    const cat = category(d);
    const pos = displayed.findIndex(entry => entry.state === d.state);
    const maximum = Math.max(...records.map(v => v.pct));
    const difference = maximum - d.pct;
    ui.detailWave.replaceChildren(createWave(d));
    ui.detailState.textContent = d.state;
    ui.detailValue.textContent = pctLabel(d.pct);
    ui.detailValue.style.color = COLOR[cat];
    ui.detailCategory.textContent = LABEL[cat];
    ui.detailCategory.style.color = COLOR[cat];
    ui.detailContext.textContent = difference < 0.05
      ? `${d.state} comparte el porcentaje más alto registrado entre las 32 entidades del conjunto de datos de 2024.`
      : `El valor de ${d.state} está ${difference.toFixed(1)} puntos porcentuales por debajo del mayor porcentaje registrado en el conjunto de datos de 2024.`;
    ui.detailYear.textContent = String(d.year);
    ui.detailHeight.textContent = `${d.height.toFixed(3)} px`;
    ui.detailCount.textContent = `${formatIndex(pos === -1 ? 0 : pos)} / ${displayed.length}`;
    ui.previous.disabled = displayed.length < 2;
    ui.next.disabled = displayed.length < 2;
  }

  function openDetails(d) {
    priorFocus = document.activeElement;
    fillDetails(d);
    ui.overlay.hidden = false;
    document.body.style.overflow = 'hidden';
    ui.close.focus();
  }

  function closeDetails() {
    ui.overlay.hidden = true;
    document.body.style.overflow = '';
    selected = null;
    if (priorFocus && priorFocus.isConnected) priorFocus.focus();
  }

  function navigateDetails(delta) {
    if (!displayed.length || !selected) return;
    const pos = displayed.findIndex(d => d.state === selected.state);
    if (pos === -1) return;
    const next = (pos + delta + displayed.length) % displayed.length;
    fillDetails(displayed[next]);
    ui.close.focus();
  }

  function connectEvents() {
    document.querySelectorAll('[data-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.filter;
        document.querySelectorAll('[data-filter]').forEach(b => {
          const current = b === btn;
          b.classList.toggle('is-active', current);
          b.setAttribute('aria-pressed', String(current));
        });
        renderSignals();
      });
    });
    ui.search.addEventListener('input', renderSignals);
    ui.sort.addEventListener('change', renderSignals);
    $('#reset-filters').addEventListener('click', () => {
      ui.search.value = '';
      ui.sort.value = 'desc';
      document.querySelector('[data-filter="all"]').click();
      ui.search.focus();
    });
    ui.close.addEventListener('click', closeDetails);
    ui.backdrop.addEventListener('click', closeDetails);
    ui.previous.addEventListener('click', () => navigateDetails(-1));
    ui.next.addEventListener('click', () => navigateDetails(1));
    document.addEventListener('keydown', event => {
      if (ui.overlay.hidden) return;
      if (event.key === 'Escape') { closeDetails(); return; }
      if (event.key === 'ArrowRight') { navigateDetails(1); return; }
      if (event.key === 'ArrowLeft') { navigateDetails(-1); return; }
      if (event.key === 'Tab') {
        const focusables = [...ui.panel.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled)')];
        const first = focusables[0], last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
  }

  async function start() {
    connectEvents();
    try {
      const text = await loadSourceCSV();
      records = parseCSV(text);
      validateRecords(records);
      drawSummary();
      renderSignals();
      console.info('México desconectado: 32 registros válidos del CSV ENDUTIH 2024.');
    } catch (error) {
      console.error(error);
      ui.grid.setAttribute('aria-busy', 'false');
      ui.grid.replaceChildren();
      const notice = document.createElement('p');
      notice.className = 'empty-state';
      notice.textContent = 'No fue posible cargar el CSV. Verifica que los archivos estén juntos: index.html, app.js, estilos.css y datos_2024.csv. ' + error.message;
      ui.grid.append(notice);
      ui.results.textContent = 'Error al cargar los datos';
    }
  }
  start();
})();
