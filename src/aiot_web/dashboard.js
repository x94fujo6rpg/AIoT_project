const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DAY_STATES = { complete: "完整", partial: "部分缺漏", empty: "無資料" };

function drawCalendar(panel, month, selected, statuses) {
  const grid = panel.querySelector(".calendar");
  const focusedDate = grid.querySelector(":focus")?.dataset.date;
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const leadingDays = (month.getUTCDay() + 6) % 7;
  const cells = document.createDocumentFragment();

  panel.dataset.month = month.toISOString().slice(0, 10);
  panel.querySelector(".month-label").textContent = `${year} 年 ${monthIndex + 1} 月`;
  panel.querySelector(".prev").disabled = year === 100 && monthIndex === 0;
  panel.querySelector(".next").disabled = year === 9998 && monthIndex === 11;

  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const weeks = Math.ceil((leadingDays + lastDay) / 7);
  for (let index = 0; index < weeks * 7; index++) {
    const day = new Date(month.getTime() + (index - leadingDays) * DAY);
    const iso = day.toISOString().slice(0, 10);
    const status = statuses[iso] ?? "empty";
    const button = document.createElement("button");
    button.type = "button";
    button.className = `date-button ${status}`;
    button.classList.toggle("outside", day.getUTCMonth() !== monthIndex);
    button.dataset.date = iso;
    button.textContent = day.getUTCDate();
    button.disabled = day.getUTCFullYear() < 100 || day.getUTCFullYear() > 9998;
    button.setAttribute("aria-label", `${iso} ${DAY_STATES[status]}`);
    button.setAttribute("aria-pressed", String(iso === selected));
    cells.append(button);
  }
  grid.replaceChildren(cells);
  if (focusedDate) {
    grid.querySelector(`[data-date="${focusedDate}"]`)?.focus({ preventScroll: true });
  }
}

function yScale(values) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return { min: 0, max: 1, ticks: [], factor: 1 };

  // Normalize extreme magnitudes before padding so the scale stays finite.
  const magnitude = Math.max(...valid.map(Math.abs));
  const factor = magnitude > 1e100 || (magnitude > 0 && magnitude < 1e-100) ? magnitude : 1;
  const minimum = Math.min(...valid) / factor;
  const maximum = Math.max(...valid) / factor;
  const span = maximum - minimum;
  const padding = span ? Math.max(span * 0.1, magnitude / factor * 1e-14) : Math.abs(maximum) * 0.1 || 1;
  const floor = minimum - padding;
  const ceiling = maximum + padding;
  const roughStep = (ceiling - floor) / 4;
  const unit = 10 ** Math.floor(Math.log10(roughStep));
  const step = ([1, 2, 2.5, 5, 10].find(candidate => candidate * unit >= roughStep) ?? 10) * unit;
  const first = Math.floor(floor / step);
  const last = Math.ceil(ceiling / step);
  const ticks = Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
  return { min: ticks[0], max: ticks.at(-1), ticks, factor };
}

function timeTicks(period, count, width) {
  if (period === "day") return Array.from({ length: 24 }, (_, hour) => hour);
  const days = count / 24;
  const slots = Math.max(2, Math.floor(width / 43));
  const interval = Math.ceil((days - 1) / (slots - 1));
  return Array.from({ length: days }, (_, day) => day)
    .filter(day => (day % interval === 0 && day < days - interval / 2) || day === days - 1)
    .map(day => day * 24);
}

function renderChart(card, series, payload) {
  const heading = document.createElement("h3");
  heading.textContent = series.name;
  const plot = document.createElement("div");
  plot.className = "plot";
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", `${series.name} 折線圖，使用左右方向鍵查看每小時數值`);
  const crosshair = document.createElement("i");
  crosshair.className = "crosshair";
  crosshair.hidden = true;
  const dot = document.createElement("i");
  dot.className = "plot-dot";
  dot.hidden = true;
  const tooltip = document.createElement("output");
  tooltip.className = "plot-tooltip";
  tooltip.hidden = true;
  plot.append(canvas, crosshair, dot, tooltip);
  card.append(heading, plot);

  const ctx = canvas.getContext("2d");
  const values = series.values;
  const scale = yScale(values);
  const start = Date.parse(`${payload.start}T00:00:00Z`);
  const time = index => new Date(start + index * HOUR).toISOString();
  let coordinates;
  let activeIndex = null;

  function hideTooltip() {
    crosshair.hidden = true;
    dot.hidden = true;
    tooltip.hidden = true;
    activeIndex = null;
  }

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;

    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.font = '10px ui-monospace, "Cascadia Mono", monospace';
    const yLabels = scale.ticks.map(tick => {
      const reading = tick * scale.factor;
      if (!Number.isFinite(reading)) return "";
      const inExponential = Math.abs(reading) >= 1e7 || Math.abs(reading) < 0.001;
      return reading !== 0 && inExponential ? reading.toExponential(2) : String(+reading.toPrecision(8));
    });
    const left = Math.max(24, ...yLabels.map(label => ctx.measureText(label).width + 10));
    const right = width - 16;
    const top = 32;
    const plotWidth = right - left;
    if (plotWidth <= 0) return;

    const staggered = payload.period === "day" && plotWidth / 23 < 15;
    const bottom = height - (staggered ? 32 : 23);
    const x = index => left + index * plotWidth / (values.length - 1);
    const y = value => top + (scale.max - value) * (bottom - top) / (scale.max - scale.min);
    coordinates = { left, right, bottom, x, y };
    hideTooltip();

    ctx.fillStyle = "#536a61";
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.strokeStyle = "#e7eee9";
    ctx.lineWidth = 1;
    ctx.beginPath();
    scale.ticks.forEach((tick, index) => {
      const position = y(tick);
      ctx.moveTo(left, position);
      ctx.lineTo(right, position);
      ctx.fillText(yLabels[index], left - 7, position);
    });
    ctx.stroke();
    ctx.strokeStyle = "#ccdcd2";
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(left, bottom);
    ctx.lineTo(right, bottom);
    ctx.stroke();

    ctx.textAlign = "center";
    timeTicks(payload.period, values.length, plotWidth).forEach(index => {
      const position = x(index);
      const label = payload.period === "day" ? time(index).slice(11, 13) : time(index).slice(5, 10);
      ctx.beginPath();
      ctx.moveTo(position, bottom);
      ctx.lineTo(position, bottom + 4);
      ctx.stroke();
      const halfLabel = ctx.measureText(label).width / 2;
      const labelX = Math.min(width - halfLabel, Math.max(halfLabel, position));
      ctx.fillText(label, labelX, bottom + (staggered && index % 2 ? 24 : 13));
    });

    if (!scale.ticks.length) {
      ctx.font = "13px system-ui, sans-serif";
      ctx.fillText("此期間無資料", (left + right) / 2, (top + bottom) / 2);
      return;
    }

    ctx.strokeStyle = "#168066";
    ctx.fillStyle = "#168066";
    ctx.lineWidth = 1.75;
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (const [index, value] of values.entries()) {
      if (value === null) continue;
      const pointX = x(index);
      const pointY = y(value / scale.factor);
      if (index > 0 && values[index - 1] !== null) {
        ctx.lineTo(pointX, pointY);
      } else {
        ctx.moveTo(pointX, pointY);
      }
    }
    ctx.stroke();

    ctx.beginPath();
    for (const [index, value] of values.entries()) {
      if (value === null) continue;
      const isolated = values[index - 1] == null && values[index + 1] == null;
      if (isolated || payload.period === "day") {
        const pointX = x(index);
        const pointY = y(value / scale.factor);
        ctx.moveTo(pointX + 2, pointY);
        ctx.arc(pointX, pointY, 2, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  function showTooltip(index, position) {
    const value = values[index];
    const timestamp = time(index).slice(0, 13).replace("T", " ");
    activeIndex = index;
    crosshair.style.left = `${position}px`;
    crosshair.style.height = `${coordinates.bottom - 30}px`;
    crosshair.hidden = false;
    dot.hidden = value === null;
    if (value !== null) {
      dot.style.left = `${coordinates.x(index)}px`;
      dot.style.top = `${coordinates.y(value / scale.factor)}px`;
    }
    const text = `${value} (${timestamp})`;
    if (tooltip.textContent !== text) tooltip.textContent = text;
    tooltip.hidden = false;
    const maxLeft = canvas.clientWidth - tooltip.offsetWidth;
    tooltip.style.left = `${Math.max(0, Math.min(maxLeft, position - tooltip.offsetWidth / 2))}px`;
  }

  canvas.onpointermove = event => {
    if (!coordinates) return;
    const { left, right } = coordinates;
    const position = Math.min(right, Math.max(left, event.clientX - canvas.getBoundingClientRect().left));
    const index = Math.round((position - left) * (values.length - 1) / (right - left));
    showTooltip(index, position);
  };
  canvas.onpointerleave = hideTooltip;
  canvas.onpointercancel = hideTooltip;
  canvas.onblur = hideTooltip;
  canvas.onkeydown = event => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction || !coordinates) return;
    event.preventDefault();
    const index = Math.max(0, Math.min(values.length - 1, (activeIndex ?? -1) + direction));
    showTooltip(index, coordinates.x(index));
  };

  return { canvas, draw };
}

export default function ({ parentElement, data, setStateValue }) {
  const sitePicker = parentElement.querySelector("#site");
  const welcome = parentElement.querySelector(".welcome");
  const error = parentElement.querySelector(".error");
  const calendarTitle = parentElement.querySelector("#calendar-title");
  const panel = parentElement.querySelector(".date-panel");
  const readings = parentElement.querySelector(".readings");
  const grid = readings.querySelector(".chart-grid");

  sitePicker.replaceChildren(new Option("請選擇廠區", ""), ...data.sites.map(site => new Option(site)));
  sitePicker.value = data.site;
  sitePicker.disabled = data.sites.length === 0;
  sitePicker.onchange = () => {
    setStateValue("filters", { site: sitePicker.value, start: "", period: "day" });
  };

  welcome.hidden = Boolean(data.site || data.error);
  error.hidden = !data.error;
  error.textContent = data.error ?? "";
  calendarTitle.hidden = panel.hidden = readings.hidden = !data.start;
  if (!data.start) {
    delete panel.dataset.site;
    grid.replaceChildren();
    return;
  }

  const keepMonth = panel.dataset.site === data.site && panel.dataset.start === data.start;
  const initialMonth = keepMonth ? panel.dataset.month : `${data.start.slice(0, 7)}-01`;
  panel.dataset.site = data.site;
  panel.dataset.start = data.start;
  let month = new Date(`${initialMonth}T00:00:00Z`);
  const refreshCalendar = () => drawCalendar(panel, month, data.start, data.statuses);
  refreshCalendar();
  const shiftMonth = offset => {
    month = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + offset, 1));
    refreshCalendar();
  };
  panel.querySelector(".prev").onclick = () => shiftMonth(-1);
  panel.querySelector(".next").onclick = () => shiftMonth(1);
  panel.querySelector(".calendar").onclick = event => {
    const day = event.target.closest("button[data-date]")?.dataset.date;
    if (!day || day === data.start) return;
    setStateValue("filters", { site: data.site, start: day, period: data.period });
  };

  readings.querySelectorAll("[data-period]").forEach(button => {
    const period = button.dataset.period;
    button.setAttribute("aria-pressed", String(period === data.period));
    button.onclick = () => {
      if (period !== data.period) setStateValue("filters", { site: data.site, start: data.start, period });
    };
  });
  readings.querySelector("#range-title").textContent =
    data.period === "day" ? data.start : `${data.start} ~ ${data.end}`;

  const charts = new Map();
  const cards = document.createDocumentFragment();
  for (const series of data.series) {
    const card = document.createElement("article");
    card.className = "chart-card";
    const { canvas, draw } = renderChart(card, series, data);
    charts.set(canvas, draw);
    cards.append(card);
  }
  grid.replaceChildren(cards);
  const observer = new ResizeObserver(entries => {
    for (const entry of entries) charts.get(entry.target)();
  });
  for (const canvas of charts.keys()) observer.observe(canvas);
  return () => observer.disconnect();
}
