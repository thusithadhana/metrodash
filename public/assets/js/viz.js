/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - chart builders
 * Each returns an HTML/SVG string. Animation is pure CSS (draw-in, grow, pop)
 * keyed off --i for staggering. Every mark carries a data-tip for hover.
 * Colours come from the validated categorical slots (--s1..--s8) and the
 * fixed status colours; values are always printed as text beside the mark.
 */

const Viz = (() => {
  const { esc } = UI;
  const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];
  const STATUS = { good: 'var(--good)', warning: 'var(--warning)', serious: 'var(--serious)', critical: 'var(--critical)', info: 'var(--accent)' };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Radial progress with optional pace marker (where we "should" be today).
  function ring({ pct = 0, size = 180, stroke = 14, color = 'var(--accent)', gradient = true, pace = null, center = '', label = '', tip = '' }) {
    const r = (size - stroke) / 2 - 4;
    const c = 2 * Math.PI * r;
    const p = clamp(Number(pct) || 0, 0, 100);
    const id = 'g' + Math.random().toString(36).slice(2, 8);
    const paceMark = pace != null ? (() => {
      const a = (clamp(pace, 0, 100) / 100) * 2 * Math.PI;
      const x1 = size / 2 + (r - stroke / 2 - 4) * Math.cos(a), y1 = size / 2 + (r - stroke / 2 - 4) * Math.sin(a);
      const x2 = size / 2 + (r + stroke / 2 + 4) * Math.cos(a), y2 = size / 2 + (r + stroke / 2 + 4) * Math.sin(a);
      return `<line class="ring-pace pop" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    })() : '';
    return `
      <div class="ring" style="width:${size}px;height:${size}px" ${tip ? `data-tip="${esc(tip)}"` : ''} role="img" aria-label="${esc(label || '')} ${p.toFixed(0)}%">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
          ${gradient ? `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--accent-2)"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>` : ''}
          <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"/>
          <circle class="ring-arc" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"
            stroke="${gradient ? `url(#${id})` : color}" style="--len:${c};--off:${c * (1 - p / 100)}"/>
          ${paceMark}
        </svg>
        <div class="ring-center">${center}${label ? `<div class="ring-label">${esc(label)}</div>` : ''}</div>
      </div>`;
  }

  function barName(it) {
    const text = `${esc(it.name)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}`;
    const photo = UI.staffPhoto(it.person);
    return photo ? `<div class="bar-name with-photo">${photo}<span>${text}</span></div>` : `<div class="bar-name">${text}</div>`;
  }

  // Horizontal bars: name | bar (+target tick) | value. Bars cap at 100% of max.
  function bars(items, { max = null, compact = false } = {}) {
    const m = max || Math.max(1, ...items.map(it => Math.max(Number(it.value) || 0, Number(it.target) || 0)));
    return `<div class="bars">${items.map((it, i) => {
      const w = clamp(((Number(it.value) || 0) / m) * 100, 0, 100);
      const t = it.target ? clamp((it.target / m) * 100, 0, 100) : null;
      return `
        <div class="bar-row${compact ? ' compact' : ''}" ${it.tip ? `data-tip="${esc(it.tip)}"` : ''}>
          ${barName(it)}
          <div class="bar-track">
            <div class="bar-fill grow" style="width:${w}%;--c:${it.color || 'var(--accent)'};--i:${i}"></div>
            ${t != null ? `<div class="bar-target pop" style="left:calc(${t}% - 1px);--i:${i}"></div>` : ''}
          </div>
          <div class="bar-val">${it.valueHtml || esc(it.valueText || '')}${it.subText ? `<small>${esc(it.subText)}</small>` : ''}</div>
        </div>`;
    }).join('')}</div>`;
  }

  // Vertical columns (optionally stacked).
  function columns(items, { height = 180 } = {}) {
    const totals = items.map(it => it.stack ? it.stack.reduce((a, s) => a + s.value, 0) : (Number(it.value) || 0));
    const m = Math.max(1, ...totals);
    return `<div class="cols" style="height:${height}px">${items.map((it, i) => {
      const h = (totals[i] / m) * 100;
      const body = it.stack
        ? `<div class="col-stack grow-y" style="height:${h}%;--i:${i}">${it.stack.map(s => `<span style="flex:${s.value || 0};background:${s.color}"></span>`).join('')}</div>`
        : `<div class="col-bar grow-y" style="height:${h}%;--c:${it.color || 'var(--accent)'};--i:${i}"></div>`;
      return `<div class="col" ${it.tip ? `data-tip="${esc(it.tip)}"` : ''}>
          <div class="col-val">${esc(it.valueText != null ? it.valueText : totals[i])}</div>${body}
          <div class="col-label">${esc(it.label)}</div></div>`;
    }).join('')}</div>`;
  }

  // Donut with 2px surface gaps; legend lists name, value, share.
  function donut(segments, { size = 170, stroke = 22, center = '', format = v => v, legend = true } = {}) {
    const total = segments.reduce((a, s) => a + (Number(s.value) || 0), 0) || 1;
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const gap = segments.length > 1 ? 2 : 0;
    let acc = 0;
    const arcs = segments.map((s, i) => {
      const len = (s.value / total) * c;
      const seg = Math.max(0, len - gap);
      const html = `<circle class="donut-seg" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${s.color}" stroke-width="${stroke}"
        style="--seg:${seg};--rest:${c - seg};--start:${-acc};--circ:${c};--sw:${stroke}px;--i:${i}"
        data-tip="${esc(`<b>${s.name}</b><br>${format(s.value)} · ${((s.value / total) * 100).toFixed(1)}%`)}"/>`;
      acc += len;
      return html;
    }).join('');
    const legendHtml = legend ? `<div class="legend">${segments.map(s => `
      <div class="legend-row"><span class="sw" style="--c:${s.color}"></span><span class="nm">${esc(s.name)}</span>
      <span class="vl">${esc(format(s.value))}</span><span class="pc">${((s.value / total) * 100).toFixed(0)}%</span></div>`).join('')}</div>` : '';
    return `<div class="donut-wrap"><div class="donut" style="width:${size}px;height:${size}px">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${arcs}</svg>
        <div class="ring-center">${center}</div></div>${legendHtml}</div>`;
  }

  // Tall segmented bar: one whole split into parts, share printed inside when it fits.
  function seg(parts, { format = v => v } = {}) {
    const total = parts.reduce((a, p) => a + (Number(p.value) || 0), 0) || 1;
    return `<div class="seg" role="img" aria-label="${esc(parts.map(p => `${p.name} ${format(p.value)}`).join(', '))}">${parts.filter(p => p.value > 0).map((p, i) => {
      const share = (p.value / total) * 100;
      return `<span class="${p.darkInk ? 'dark-ink' : ''}" style="flex:${p.value};--c:${p.color};--i:${i}"
        data-tip="${esc(`<b>${p.name}</b><br>${format(p.value)} · ${share.toFixed(1)}%`)}">${share >= 12 ? `${share.toFixed(0)}%` : ''}</span>`;
    }).join('')}</div>`;
  }

  function meter(pctValue, { pace = null, color = 'var(--accent)', i = 0, paceLabel = 'pace' } = {}) {
    const w = clamp(Number(pctValue) || 0, 0, 100);
    return `<div class="meter"><div class="meter-fill grow" style="width:${w}%;--c:${color};--i:${i}"></div>
      ${pace != null ? `<div class="meter-pace pop" style="left:calc(${clamp(pace, 0, 100)}% - 1px);--i:${i}" data-label="${esc(paceLabel)}"></div>` : ''}</div>`;
  }

  const statusColor = s => STATUS[s] || STATUS.info;
  const series = i => SERIES[i % SERIES.length];

  return { ring, bars, columns, donut, seg, meter, statusColor, series, SERIES, STATUS };
})();

if (typeof window !== 'undefined') window.Viz = Viz;
