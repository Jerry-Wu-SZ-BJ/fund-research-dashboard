const dayMilliseconds = 86400000;
const svgNamespace = "http://www.w3.org/2000/svg";
const pct = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });

function html(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

function svg(tag, attributes, text) {
  const element = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text != null) element.textContent = text;
  return element;
}

export function dailyPoints(series) {
  const base = Date.parse(`${series?.from}T00:00:00Z`);
  if (!Number.isFinite(base) || !Array.isArray(series.offsets) || !Array.isArray(series.values)) return null;
  return series.offsets.map((offset, index) => ({
    date: new Date(base + offset * dayMilliseconds).toISOString().slice(0, 10), value: series.values[index],
  }));
}

function sortedPoints(points) {
  const items = points.filter(point => /^\d{4}-\d{2}-\d{2}$/.test(point?.date || "")
    && Number.isFinite(point.value) && point.value > 0);
  return [...new Map(items.map(row => [row.date, row])).values()].sort((a, b) => a.date.localeCompare(b.date));
}

function intervals(points, begin, end, indexByDate) {
  const source = points.slice(begin, end + 1);
  const base = source[0].value;
  let peak = 0;
  let benchmarkBase;
  return source.map(point => {
    const benchmark = indexByDate.get(point.date);
    if (benchmark != null) benchmarkBase ??= benchmark;
    peak = Math.max(peak, point.value);
    return { date: point.date, nav: point.value / base, drawdown: point.value / peak - 1,
      benchmark: benchmark == null ? null : benchmark / benchmarkBase };
  });
}

function scale(values, count) {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max === min) {
    const padding = Math.max(Math.abs(max) * .02, .0001);
    min -= padding;
    max += padding;
  }
  const step = (max - min) / count;
  const unit = 10 ** Math.floor(Math.log10(step));
  const interval = ([1, 2, 2.5, 5, 10].find(n => n >= step / unit) ?? 10) * unit;
  const bottom = Math.floor(min / interval + 1e-9) * interval;
  const top = Math.ceil(max / interval - 1e-9) * interval;
  const ticks = Array.from({ length: Math.round((top - bottom) / interval) + 1 }, (_, index) => bottom + index * interval);
  return { bottom, top, ticks };
}

function calendarStart(latest, months) {
  const date = new Date(`${latest}T00:00:00Z`);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

function metricsFor(data, daily) {
  const count = data.length - 1;
  const cumulative = data[count].nav - 1;
  const days = (Date.parse(data[count].date) - Date.parse(data[0].date)) / dayMilliseconds;
  const annual = days > 0 ? data[count].nav ** (365.25 / days) - 1 : null;
  const maxDrawdown = Math.min(...data.map(point => point.drawdown));
  const returns = data.slice(1).map((point, index) => point.nav / data[index].nav - 1);
  const mean = returns.reduce((sum, value) => sum + value, 0) / count;
  const variance = count > 1 ? returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (count - 1) : null;
  const volatility = daily && variance != null ? Math.sqrt(variance * 252) : null;
  return [["区间收益", cumulative, pct], ["最大回撤", maxDrawdown, pct], ["年化波动", volatility, pct],
    ["年化收益", annual, pct], ["Sharpe", volatility > 0 ? mean * 252 / volatility : null],
    ["Calmar", maxDrawdown < 0 && annual != null ? annual / -maxDrawdown : null]];
}

export function mountNavChart(section, nav, { overview = false, name = "基金净值", reference, managers = [], daily = false } = {}) {
  const points = sortedPoints(nav);
  if (points.length < 2) {
    section.append(html("p", "empty", "净值序列不足。"));
    return () => {};
  }
  const last = points.length - 1;
  const latest = points[last].date;
  const referenceName = reference?.name;
  const dates = new Set(points.map(point => point.date));
  const indexByDate = new Map(sortedPoints(reference?.points || []).filter(point => dates.has(point.date)).map(point => [point.date, point.value]));
  const canCompare = Boolean(referenceName && indexByDate.size > 1);
  const caption = overview ? "基金净值" : name;
  let start = 0;
  let end = last;
  let currentIndex = null;
  let chart;
  let pending;
  let showFund = true;
  let showBenchmark = canCompare;

  const presets = html("div", "fund-nav-presets");
  presets.setAttribute("aria-label", overview ? "概览净值区间" : "净值区间");
  if (!overview) presets.append(html("span", null, "区间"));
  const controls = html("div", "fund-chart-date-range");
  const datesInput = ["起始", "结束"].map((label, index) => {
    const wrapper = html("label", null, label);
    const input = html("input");
    input.type = "date";
    input.min = points[0].date;
    input.max = latest;
    input.setAttribute("aria-label", index ? "净值区间结束日期" : "净值区间起始日期");
    wrapper.append(input);
    if (index) controls.append(html("span", null, "—"));
    controls.append(wrapper);
    return input;
  });
  const reset = html("button", "button", "全部区间");
  reset.type = "button";
  controls.append(reset);

  const selectedSummary = html("p", "fund-chart-window-note");
  const summary = html("div", "metric-grid fund-chart-metrics");
  const legend = html("div", "fund-chart-legend");
  const fundButton = html("button", "fund-chart-legend-fund", caption);
  fundButton.type = "button";
  legend.append(fundButton);
  const benchmarkButton = html("button", "fund-chart-legend-benchmark", referenceName);
  benchmarkButton.type = "button";
  if (canCompare) legend.append(benchmarkButton);
  const actual = html("p", "fund-chart-range-note");
  const wrapper = html("div", "fund-chart-plot");
  const hover = html("div", "fund-chart-hover");
  hover.hidden = true;
  const endpoint = html("p", "fund-chart-end");
  endpoint.id = `${section.id}-summary`;
  const track = html("div", "fund-chart-zoom");
  track.setAttribute("aria-label", "净值图缩放区间");
  const rail = html("div", "fund-chart-rail");
  const thumbRange = html("span");
  rail.append(thumbRange);
  const inputs = [0, 1].map(index => {
    const input = html("input", index ? "fund-chart-end-range" : "fund-chart-start-range");
    input.type = "range";
    input.min = 0;
    input.max = last;
    input.setAttribute("aria-label", index ? "净值图结束日期" : "净值图起始日期");
    return input;
  });
  const labels = html("div", "fund-chart-zoom-labels");
  const from = html("span");
  const to = html("span");
  labels.append(from, html("small", null, "拖动横条中段可平移，拖动两端可缩放"), to);
  track.append(rail, ...inputs, labels);

  const presetOptions = overview ? [["近3月", 3], ["近6月", 6], ["近1年", 12], ["全部", 0]]
    : [["全部", 0], ["今年以来", `${latest.slice(0, 4)}-01-01`], ["近1月", 1], ["近1年", 12], ["近3年", 36], ["近5年", 60]];
  if (!overview) for (const manager of managers.filter(item => item?.name && (item.start || item.startDate))) {
    presetOptions.push([`${manager.name} · 任职以来`, manager.start || manager.startDate]);
  }
  const choices = presetOptions.map(([label, anchor]) => {
    const boundary = typeof anchor === "number" ? calendarStart(latest, anchor) : anchor;
    const index = anchor === 0 ? 0 : Math.max(0, Math.min(last - 1, points.findLastIndex(row => row.date <= boundary)));
    const button = html("button", "button", label);
    button.type = "button";
    button.addEventListener("click", () => setRange(index, last, button));
    presets.append(button);
    return { label, index, button };
  });
  let chosen = choices.find(choice => choice.label === (overview ? "近1年" : "全部"));
  section.append(presets);
  if (!overview) section.append(selectedSummary, summary);
  section.append(controls, legend, actual, wrapper, endpoint, track);

  function render() {
    pending = null;
    const data = intervals(points, start, end, indexByDate);
    const limit = data.length - 1;
    const width = Math.max(wrapper.clientWidth, 265);
    const height = width < 420 ? 278 : overview ? 300 : 326;
    const left = width < 420 ? 40 : 52;
    const right = width - 16;
    const top = 33;
    const navBottom = Math.round(height * .57);
    const ddTop = Math.round(height * .683);
    const bottom = height - 24;
    const mainValues = data.flatMap(point => [showFund ? point.nav : null, showBenchmark ? point.benchmark : null]).filter(Number.isFinite);
    const navAxis = scale(mainValues.length ? mainValues : [1], width < 420 ? 4 : 5);
    const ddLow = Math.min(...data.map(point => point.drawdown));
    const ddAxis = ddLow < 0 ? scale([ddLow, 0], 3) : { bottom: -.01, top: 0, ticks: [0] };
    const x = index => left + index / limit * (right - left);
    const y = value => navBottom - (value - navAxis.bottom) / (navAxis.top - navAxis.bottom) * (navBottom - top);
    const ydd = value => ddTop + value / ddAxis.bottom * (bottom - ddTop);
    chart = svg("svg", { class: "fund-nav-svg", height, viewBox: `0 0 ${width} ${height}`, role: "slider", tabindex: 0,
      "aria-valuemin": 1, "aria-valuemax": data.length, "aria-valuenow": data.length, "aria-valuetext": data[limit].date,
      "aria-label": `净值与区间回撤，${caption}${canCompare ? `与${referenceName}` : ""}，按左右方向键选择日期` });
    const tickLabel = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
    const drawTicks = (axis, position, isPercent = false) => {
      for (const value of axis.ticks) {
        chart.append(svg("line", { x1: left, x2: right, y1: position(value), y2: position(value), class: "fund-nav-grid" }),
          svg("text", { x: left - 7, y: position(value) + 4, "text-anchor": "end" },
            isPercent ? `${tickLabel.format(value * 100)}%` : tickLabel.format(value)));
      }
    };
    const path = (key, scaleValue) => {
      let consecutive = false;
      return data.map((row, index) => {
        const value = row[key];
        if (!Number.isFinite(value)) { consecutive = false; return ""; }
        const segment = `${consecutive ? "L" : "M"}${x(index).toFixed(1)} ${scaleValue(value).toFixed(1)}`;
        consecutive = true;
        return segment;
      }).join(" ");
    };
    chart.append(svg("text", { x: 2, y: 14, class: "fund-nav-axis-title" }, "净值（起点 = 1）"));
    drawTicks(navAxis, y);
    if (showBenchmark) chart.append(svg("path", { class: "fund-nav-index", d: path("benchmark", y) }));
    if (showFund) chart.append(svg("path", { class: "fund-nav-series", d: path("nav", y) }));
    chart.append(svg("text", { x: 2, y: ddTop - 15, class: "fund-nav-axis-title" }, "基金区间回撤"));
    drawTicks(ddAxis, ydd, true);
    const downPath = path("drawdown", ydd);
    chart.append(svg("path", { class: "fund-nav-drawdown-fill", d: `${downPath} L${right} ${ddTop} L${left} ${ddTop} Z` }),
      svg("path", { class: "fund-nav-drawdown", d: downPath }));
    const dateTicks = width < 600 ? 3 : width < 925 ? 4 : 6;
    for (let tick = 0; tick <= dateTicks; tick++) {
      const index = Math.round(limit * tick / dateTicks);
      if (tick && index === Math.round(limit * (tick - 1) / dateTicks)) continue;
      const anchor = tick === 0 ? "start" : index === limit ? "end" : "middle";
      chart.append(svg("text", { x: x(index), y: height - 7, "text-anchor": anchor }, data[index].date));
    }
    const cursor = svg("g", { class: "fund-nav-cursor", visibility: "hidden" });
    const vertical = [[top, navBottom], [ddTop, bottom]].map(([y1, y2]) => svg("line", { y1, y2 }));
    const markers = ["fund-nav-fund-dot", "fund-nav-index-dot", "fund-nav-dd-dot"].map(className => svg("circle", { r: 4, class: className }));
    cursor.append(...vertical, ...markers);
    chart.append(cursor);
    wrapper.replaceChildren(chart, hover);

    function mark(index) {
      currentIndex = index;
      const point = data[index];
      const column = x(index);
      for (const line of vertical) {
        line.setAttribute("x1", column);
        line.setAttribute("x2", column);
      }
      [showFund ? y(point.nav) : null, showBenchmark && point.benchmark != null ? y(point.benchmark) : null,
        ydd(point.drawdown)].forEach((position, index) => {
        markers[index].setAttribute("visibility", position == null ? "hidden" : "visible");
        if (position != null) {
          markers[index].setAttribute("cx", column);
          markers[index].setAttribute("cy", position);
        }
      });
      cursor.setAttribute("visibility", "visible");
      chart.setAttribute("aria-valuenow", index + 1);
      chart.setAttribute("aria-valuetext", point.date);
      hover.replaceChildren(html("strong", null, point.date));
      if (showFund) hover.append(html("span", null, `${caption} ${point.nav.toFixed(3)}`));
      if (showBenchmark && point.benchmark != null) hover.append(html("span", null, `${referenceName} ${point.benchmark.toFixed(3)}`));
      hover.append(html("span", null, `区间回撤 ${pct.format(point.drawdown)}`));
      hover.hidden = false;
      hover.style.left = `${Math.max(4, Math.min(column + 12, width - hover.offsetWidth - 4))}px`;
    }
    chart.addEventListener("pointermove", event => {
      const bounds = chart.getBoundingClientRect();
      const position = (event.clientX - bounds.left) * width / Math.max(1, bounds.width);
      mark(Math.max(0, Math.min(limit, Math.round((position - left) / (right - left) * limit))));
    });
    chart.addEventListener("pointerleave", () => { cursor.setAttribute("visibility", "hidden"); hover.hidden = true; });
    chart.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === "Home" ? 0 : event.key === "End" ? limit
        : Math.max(0, Math.min(limit, (currentIndex ?? limit) + (event.key === "ArrowRight" ? 1 : -1)));
      mark(target);
    });
    fundButton.setAttribute("aria-pressed", String(showFund));
    benchmarkButton.setAttribute("aria-pressed", String(showBenchmark));
    const first = data[0].date;
    const recent = data[limit];
    const firstBenchmark = data.find(point => point.benchmark != null);
    const comparisonHint = canCompare ? "基准缺失日断线。" : "";
    const laterStart = showBenchmark && firstBenchmark && firstBenchmark.date !== first ? `基准从 ${firstBenchmark.date} 起归一。` : "";
    actual.textContent = `实际绘图区间 ${first} — ${recent.date} · 基金净值以区间首日为1，回撤从该日起算。${comparisonHint}${laterStart}`;
    endpoint.replaceChildren(html("span", null, `${caption}： ${recent.nav.toFixed(2)}  ${recent.date}`));
    const lastBenchmark = data.findLast(point => point.benchmark != null);
    if (showBenchmark && lastBenchmark) endpoint.append(html("span", null, `${referenceName}： ${lastBenchmark.benchmark.toFixed(2)}  ${lastBenchmark.date}`));
    if (!overview) {
      selectedSummary.textContent = `${chosen?.label || "自选区间"} · ${first} — ${recent.date} · ${data.length}个净值日`;
      summary.replaceChildren(...metricsFor(data, daily).map(([label, value, format]) => {
        const cell = html("div", "metric-card");
        const result = Number.isFinite(value) ? format ? format.format(value) : value.toFixed(2) : "—";
        cell.append(html("span", null, label), html("strong", null, result));
        if (label === "区间收益") cell.append(html("small", null, `${first}—${recent.date}`));
        if (label === "Sharpe") cell.append(html("small", null, "Rf=0%/年"));
        return cell;
      }));
    }
    hover.hidden = true;
  }

  function setRange(first, final, button, deferred = false) {
    start = Math.min(first, last - 1);
    end = Math.min(last, Math.max(final, start + 1));
    currentIndex = null;
    chosen = choices.find(choice => choice.button === button)
      || (end === last ? choices.find(choice => choice.index === start) : null);
    for (const choice of choices) choice.button.setAttribute("aria-pressed", String(choice === chosen));
    const pair = [start, end];
    pair.forEach((index, slot) => {
      inputs[slot].value = index;
      datesInput[slot].value = points[index].date;
      inputs[slot].setAttribute("aria-valuetext", points[index].date);
    });
    from.textContent = points[start].date;
    to.textContent = points[end].date;
    track.style.setProperty("--range-start", `${start / last * 100}%`);
    track.style.setProperty("--range-end", `${end / last * 100}%`);
    if (deferred) pending ??= requestAnimationFrame(render);
    else {
      if (pending != null) cancelAnimationFrame(pending);
      render();
    }
  }
  const applyDates = () => {
    const first = points.findIndex(point => point.date >= datesInput[0].value);
    const final = points.findLastIndex(point => point.date <= datesInput[1].value);
    datesInput.every(input => input.value) && first >= 0 && final > first ? setRange(first, final) : setRange(start, end);
  };
  datesInput.forEach(input => input.addEventListener("change", applyDates));
  inputs[0].addEventListener("input", () => setRange(Math.min(inputs[0].valueAsNumber, end - 1), end, undefined, true));
  inputs[1].addEventListener("input", () => setRange(start, Math.max(inputs[1].valueAsNumber, start + 1), undefined, true));
  reset.addEventListener("click", () => setRange(0, last, choices.find(choice => choice.label === "全部")?.button));
  fundButton.addEventListener("click", () => {
    if (showFund && !showBenchmark) return;
    showFund = !showFund;
    if (pending != null) cancelAnimationFrame(pending);
    render();
  });
  benchmarkButton.addEventListener("click", () => {
    if (showBenchmark && !showFund) return;
    showBenchmark = !showBenchmark;
    if (pending != null) cancelAnimationFrame(pending);
    render();
  });
  thumbRange.addEventListener("pointerdown", event => {
    const initialX = event.clientX;
    const initialStart = start;
    const span = end - start;
    const width = rail.getBoundingClientRect().width;
    thumbRange.setPointerCapture(event.pointerId);
    const move = next => {
      const shift = Math.round((next.clientX - initialX) / Math.max(width, 1) * last);
      const first = Math.max(0, Math.min(last - span, initialStart + shift));
      setRange(first, first + span, undefined, true);
    };
    thumbRange.addEventListener("pointermove", move);
    thumbRange.addEventListener("lostpointercapture", () => thumbRange.removeEventListener("pointermove", move), { once: true });
  });
  const resize = new ResizeObserver(() => { pending ??= requestAnimationFrame(render); });
  resize.observe(wrapper);
  setRange(chosen.index, last, chosen.button);
  return () => {
    resize.disconnect();
    if (pending != null) cancelAnimationFrame(pending);
  };
}
