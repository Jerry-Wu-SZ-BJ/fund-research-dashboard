const SVG = "http://www.w3.org/2000/svg";
const blank = "—";
const currency = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isNumber = Number.isFinite;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const day = value => typeof value === "string" && datePattern.test(value) && Number.isFinite(Date.parse(value));
const pct = (value, digits = 1) => isNumber(value) ? `${(value * 100).toFixed(digits)}%` : blank;
const amount = value => isNumber(value) ? currency.format(value) : blank;
const money = value => isNumber(value) ? `${currency.format(value / 1e8)} 亿元` : blank;
const fixed = (value, digits = 2) => isNumber(value) ? value.toFixed(digits) : blank;
const unit = (value, suffix) => isNumber(value) ? `${value.toFixed(2)}${suffix}` : blank;
const ratio = (numerator, denominator) => isNumber(numerator) && isNumber(denominator) && denominator > 0 ? numerator / denominator : null;

const topLayers = [
  ["stock", "股票", "#0b7774"], ["bond", "债券", "#4d79a7"], ["fund", "基金投资", "#7d69a8"],
  ["cash", "现金", "#d09b45"], ["repo", "买入返售", "#aa78a5"], ["other", "其他资产（资产层级）", "#9aa8af"],
];
const debtLayers = [
  ["fixed", "固定收益", "#0a7c78"], ["cash", "现金", "#102c45"], ["other", "其他资产", "#89989e"],
  ["stock", "股票", "#bc554a"], ["fund", "基金", "#c69a4b"],
];
const measures = [
  ["assetsCny", "net"], ["stockWeight", "stock"], ["hkStockWeight", "hk"], ["bondWeight", "bond"],
  ["cashWeight", "cash"], ["convertibleWeight", "convertible"], ["leverage", "leverage"],
  ["fixedWeight", "fixed"], ["repoWeight", "repo"], ["otherWeight", "other"],
];
const assetStudies = new Set(["pure-allocation", "bond-allocation", "convertible-allocation"]);

function fromPublishedStudy(value, suffix) {
  if (isNumber(value)) return value;
  const match = typeof value === "string" && value.match(/^(-?[0-9]+(?:\.[0-9]+)?)\s*(%|年|倍)$/);
  return match?.[2] === suffix ? Number(match[1]) / (suffix === "%" ? 100 : 1) : null;
}

export function allocationPeriods({ disclosure, tracking, holdings, fundInvestments, studies = [] } = {}) {
  const periods = new Map();
  const rowFor = date => {
    if (!periods.has(date)) periods.set(date, { date });
    return periods.get(date);
  };
  const write = (date, values) => {
    if (!day(date)) return;
    const valuesWithData = Object.entries(values).filter(([, value]) => isNumber(value) || typeof value === "string" && value !== "");
    if (valuesWithData.length) Object.assign(rowFor(date), Object.fromEntries(valuesWithData));
  };
  const reports = [
    ...(holdings?.stocks?.full || []).map(report => ["stock", report]),
    ...(holdings?.stocks?.quarterly || []).map(report => ["stock", report]),
    ...(holdings?.bonds?.reports || []).map(report => ["bond", report]),
  ];
  for (const [kind, report] of reports) {
    const value = report.metrics?.assetWeight;
    if (isNumber(value)) write(report.reportDate, { [kind]: value, source: report.sources?.join(" / ") });
  }
  for (const row of fundInvestments?.allocation || []) {
    write(row.reportDate, { fund: row.weight, fundAmount: row.amount, fundAnnouncement: row.announcementDate });
  }
  for (const row of tracking?.assets || []) {
    write(row.date, { stock: row.stock, cash: row.cash, bond: row.bond, hk: row.hkStock, net: row.assetsCny,
      leverage: row.leverage, source: row.source, announcement: row.annDate, known: row.knownDate });
  }
  for (const study of studies) {
    const data = new Map((study.items || []).map(item => [item.label, item.value]));
    if (assetStudies.has(study.id)) write(data.get("报告期末"), {
      stock: fromPublishedStudy(data.get("股票"), "%"), cash: fromPublishedStudy(data.get("现金"), "%"),
      fixed: fromPublishedStudy(data.get("固定收益资产"), "%"), bond: fromPublishedStudy(data.get("债券"), "%"),
      convertible: fromPublishedStudy(data.get("可转债"), "%"), leverage: fromPublishedStudy(data.get("总资产／净资产"), "倍"),
      source: "课题3基金财报资产配置",
    });
    if (/-disclosed-duration$/.test(study.id) || study.id === "report-disclosed-duration") {
      write(data.get("报告期末") ?? data.get("披露久期报告期"), {
        duration: fromPublishedStudy(data.get("披露反推久期"), "年"), durationSource: data.get("口径与来源"),
      });
    }
  }
  if (disclosure) {
    const { asOf, priorAsOf, change } = disclosure;
    if (day(asOf) && day(priorAsOf) && priorAsOf < asOf) {
      for (const [field, key] of measures) {
        const observed = disclosure[`${field}Date`] ?? asOf;
        if (observed !== asOf || !isNumber(disclosure[field]) || !isNumber(change?.[field])) continue;
        write(priorAsOf, { [key]: disclosure[field] - change[field], source: disclosure.assetSource });
      }
    }
    for (const [field, key] of measures) {
      write(disclosure[`${field}Date`] ?? (field === "hkStockWeight" ? disclosure.stockWeightDate : null) ?? asOf,
        { [key]: disclosure[field] });
    }
    if (day(asOf)) write(asOf, { source: disclosure.assetSource });
    if (isNumber(disclosure.disclosedDuration)) write(disclosure.disclosedDurationDate, { duration: disclosure.disclosedDuration });
  }
  return [...periods.values()].filter(row => Object.keys(row).some(key => key !== "date" && isNumber(row[key])))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function el(tag, content, classes) {
  const result = document.createElement(tag);
  if (content != null) result.textContent = content;
  if (classes) result.className = classes;
  return result;
}

function svgNode(tag, attrs, content) {
  const result = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) result.setAttribute(key, value);
  if (content != null) result.textContent = content;
  return result;
}

function panel(title, note) {
  const result = el("article", null, "panel fund-study-card fund-allocation-card");
  const head = el("div", null, "fund-allocation-heading");
  head.append(el("h3", title));
  if (note) head.append(el("span", note));
  result.append(head);
  return result;
}

function fold(title) {
  const detail = el("details", null, "fund-study-fold fund-allocation-fold");
  detail.append(el("summary", title));
  return detail;
}

function detailTable(columns, rows, spoken) {
  const scroll = el("div", null, "table-scroll fund-allocation-table");
  scroll.setAttribute("aria-label", spoken ?? "资产配置表，可横向滚动");
  scroll.tabIndex = 0;
  const grid = el("table", null, "research-table");
  const heading = el("thead");
  const top = el("tr");
  for (const label of columns) {
    const title = el("th", label);
    title.scope = "col";
    top.append(title);
  }
  heading.append(top);
  const body = el("tbody");
  for (const row of rows) {
    const line = el("tr");
    for (const value of row) line.append(el("td", value ?? blank));
    body.append(line);
  }
  grid.append(heading, body);
  scroll.append(grid);
  return scroll;
}

function stats(items) {
  const container = el("div", null, "fund-allocation-metric-grid");
  for (const [label, value, asOf] of items) {
    const card = el("div", null, "fund-allocation-metric");
    card.append(el("span", label), el("strong", value));
    if (asOf) card.append(el("small", asOf));
    container.append(card);
  }
  return container;
}

function stackChart(rows, layers, basis, width = 920, enhanced = false) {
  const host = el("div", null, "fund-allocation-chart");
  const data = rows.map(row => {
    const raw = layers.map(([key]) => row[key]);
    const known = raw.filter(isNumber);
    const total = known.length ? known.reduce((sum, value) => sum + value, 0) : null;
    const values = raw.map(value => !isNumber(value) || known.some(x => x < 0) ? null : basis === "composition" ? ratio(value, total) : value);
    return { ...row, values, total };
  });
  if (!data.some(row => row.values.some(isNumber))) {
    host.append(el("p", "暂无可得的资产配置比例。", "fund-disclosure-note"));
    return host;
  }
  const height = enhanced ? (width < 600 ? 250 : 280) : 350;
  const left = 58, right = width - (enhanced ? 24 : 28), top = enhanced ? 22 : 28, bottom = height - (enhanced ? 40 : 48);
  const times = data.map(row => Date.parse(row.date)), span = times.at(-1) - times[0];
  const position = index => left + (span ? (times[index] - times[0]) / span : .5) * (right - left);
  const high = basis === "composition" ? 1 : Math.max(1, ...data.map(row => Math.max(row.total ?? 0, row.leverage ?? 0)));
  const step = high <= 2 ? .25 : 10 ** Math.floor(Math.log10(high)) / 2;
  const max = basis === "composition" ? 1 : Math.ceil(high / step) * step;
  const ease = value => top + (1 - value / max) * (bottom - top);
  const legend = el("div", null, "fund-allocation-legend");
  const plotted = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", tabindex: 0,
    "aria-label": `${basis === "composition" ? "已披露资产构成百分比" : "季度资产配置堆叠面积图，占基金净值"}。左右方向键选择报告期` });
  const ticks = [...new Set([0, 1, max, ...Array.from({ length: 5 }, (_, i) => max * i / 4)])].sort((a, b) => a - b);
  for (const tick of ticks) {
    const y = ease(tick);
    plotted.append(svgNode("line", { x1: left, y1: y, x2: right, y2: y, class: "fund-allocation-grid" }),
      svgNode("text", { x: left - 8, y: y + 4, "text-anchor": "end" }, pct(tick, Number((tick * 100).toFixed(1)) % 1 ? 1 : 0)));
  }
  function band(points, name, color) {
    if (!points.length) return;
    const first = points[0];
    if (points.length === 1) {
      if (!first.value) return;
      const marker = svgNode("circle", { cx: first.x, cy: ease(first.ceiling), r: 2.5, fill: color });
      marker.append(svgNode("title", {}, `${first.date} · ${name} ${pct(first.value)}`));
      plotted.append(marker); return;
    }
    const vertices = [...points.map(p => `${p.x},${ease(p.ceiling)}`), ...points.slice().reverse().map(p => `${p.x},${ease(p.floor)}`)];
    const shape = svgNode("polygon", { points: vertices.join(" "), fill: color, stroke: "none" });
    shape.append(svgNode("title", {}, `${first.date} — ${points.at(-1).date} · ${name}`));
    plotted.append(shape);
  }
  layers.forEach(([, name, color], i) => {
    const tag = el("span", name);
    tag.style.setProperty("--asset-color", color);
    legend.append(tag);
    let points = [], prior = "";
    data.forEach((row, index) => {
      const signature = row.values.slice(0, i + 1).map(v => isNumber(v) ? "1" : "0").join("");
      if (!isNumber(row.values[i]) || signature !== prior) { band(points, name, color); points = []; }
      prior = signature;
      if (isNumber(row.values[i])) {
        const floor = row.values.slice(0, i).filter(isNumber).reduce((total, value) => total + value, 0);
        points.push({ x: position(index), date: row.date, value: row.values[i], floor, ceiling: floor + row.values[i] });
      }
    });
    band(points, name, color);
  });
  if (enhanced) {
    plotted.append(svgNode("line", { x1: left, x2: right, y1: ease(1), y2: ease(1), class: "fund-allocation-reference" }));
    if (basis === "nav" && data.some(row => isNumber(row.leverage))) {
      const label = el("span", "杠杆（总资产／净资产）");
      label.style.setProperty("--asset-color", "#ba3934");
      legend.append(label);
      let last = false;
      const path = data.map((row, i) => {
        if (!isNumber(row.leverage)) { last = false; return ""; }
        const entry = `${last ? "L" : "M"}${position(i)},${ease(row.leverage)}`;
        last = true;
        return entry;
      }).join(" ");
      plotted.append(svgNode("path", { d: path, "stroke-width": 2.4, stroke: "#ba3934", fill: "none" }));
    }
  }
  const labelCount = enhanced ? width < 600 ? 3 : 5 : 7;
  for (const i of new Set(Array.from({ length: labelCount }, (_, i) => Math.round((data.length - 1) * i / (labelCount - 1))))) {
    const date = data[i].date;
    plotted.append(svgNode("text", { x: position(i), y: height - (enhanced ? 12 : 15), "text-anchor": i === 0 ? "start" : i === data.length - 1 ? "end" : "middle" },
      `${date.slice(0, 4)} Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`));
  }
  const cursor = svgNode("line", { x1: left, x2: left, y1: top, y2: bottom, class: "fund-allocation-cursor" });
  const target = svgNode("rect", { x: left, y: top, width: right - left, height: bottom - top, fill: "transparent" });
  plotted.append(cursor, target);
  const quote = el("output", null, enhanced ? "fund-allocation-readout" : "fund-allocation-tooltip");
  const plot = el("div", null, "fund-allocation-plot");
  plot.append(plotted, quote);
  let selected = data.length - 1;
  function show(index) {
    selected = Math.max(0, Math.min(data.length - 1, index));
    const row = data[selected], x = position(selected);
    cursor.setAttribute("x1", x); cursor.setAttribute("x2", x);
    cursor.removeAttribute("hidden");
    quote.hidden = false;
    quote.replaceChildren(el("strong", row.date));
    layers.forEach(([, label], j) => quote.append(el("span", `${label} ${pct(row.values[j])}`)));
    if (enhanced) quote.append(el("span", `已披露金额占总资产 ${pct(ratio(row.total, row.leverage), 2)}`));
    else quote.append(el("span", `已披露分项合计/净资产 ${pct(row.total, 2)}`));
    quote.append(el("span", `总资产/净资产 ${pct(row.leverage, 2)}`));
    if (!enhanced && row.source) quote.append(el("span", `主记录 ${row.source}`));
    if (!enhanced) quote.style.left = `${Math.max(16, Math.min(84, x / width * 100))}%`;
  }
  function move(event) {
    const matrix = plotted.getScreenCTM();
    if (!matrix) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    show(data.reduce((best, _, i) => Math.abs(position(i) - local.x) < Math.abs(position(best) - local.x) ? i : best, 0));
  }
  function hide() { quote.hidden = true; cursor.setAttribute("hidden", ""); }
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerdown", move);
  if (!enhanced) target.addEventListener("pointerleave", hide);
  plotted.addEventListener("keydown", event => {
    const value = { Home: 0, End: data.length - 1, ArrowLeft: selected - 1, ArrowRight: selected + 1 }[event.key];
    if (value === undefined) return;
    event.preventDefault(); show(value);
  });
  if (enhanced) show(selected); else hide();
  host.append(legend, plot);
  return host;
}

function lineChart(rows, layers, label, { separateAxes = false, width = 800, selectedDate, onSelect } = {}) {
  const host = el("div", null, "fund-allocation-chart");
  if (!rows.length || !layers.length || !rows.some(row => layers.some(layer => isNumber(row[layer.key])))) {
    host.append(el("p", "暂无可得序列。", "fund-disclosure-note"));
    return host;
  }
  const height = separateAxes ? 300 : 178;
  const compact = width < 600;
  const left = 48, right = width - (separateAxes ? compact ? 108 : 142 : 20), top = 27, bottom = height - 30;
  const times = rows.map(row => Date.parse(row.date));
  const x = time => left + (times.at(-1) === times[0] ? .5 : (time - times[0]) / (times.at(-1) - times[0])) * (right - left);
  const geometry = values => {
    if (!values.length) return null;
    const low = Math.min(...values), high = Math.max(...values), pad = (high - low) * .1 || Math.max(Math.abs(high) * .1, .0005);
    return [low - pad, high + pad];
  };
  const all = geometry(layers.flatMap(layer => rows.map(row => row[layer.key]).filter(isNumber)));
  const extents = layers.map(layer => separateAxes ? geometry(rows.map(row => row[layer.key]).filter(isNumber)) : all);
  const y = (value, i) => {
    const [low, high] = extents[i];
    const fraction = (value - low) / (high - low);
    return top + (layers[i].reverse ? fraction : 1 - fraction) * (bottom - top);
  };
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", tabindex: 0,
    "aria-label": `${label}。左右方向键查看日期` });
  if (separateAxes) layers.forEach((layer, i) => {
    svg.append(svgNode("text", { x: i === 0 ? left : i === 1 ? right + 8 : width - 3, y: 13,
      fill: layer.color, "text-anchor": i === 2 ? "end" : "start" }, compact ? layer.compactAxis ?? layer.axis : layer.axis));
  });
  for (let n = 0; n <= 4; n++) {
    const ordinate = top + n / 4 * (bottom - top);
    svg.append(svgNode("line", { x1: left, y1: ordinate, x2: right, y2: ordinate, class: "fund-allocation-grid" }));
    layers.slice(0, separateAxes ? layers.length : 1).forEach((layer, i) => {
      const low = extents[i]?.[0], high = extents[i]?.[1];
      const value = isNumber(low) ? (layer.reverse ? low + (high - low) * n / 4 : high - (high - low) * n / 4) : null;
      svg.append(svgNode("text", { x: i === 0 ? left - 6 : i === 1 ? right + 8 : width - 3, y: ordinate + 4,
        fill: separateAxes ? layer.color : "#706a62", "text-anchor": i !== 1 ? "end" : "start" }, layer.format(value)));
    });
  }
  layers.forEach((layer, i) => {
    if (!extents[i] || layer.hidden) return;
    const valid = rows.filter(row => isNumber(row[layer.key]));
    let previous = null;
    const d = valid.map(row => {
      const time = Date.parse(row.date), cut = previous == null || (layer.gap && time - previous > layer.gap * 86400000);
      previous = time;
      return `${cut ? "M" : "L"}${x(time).toFixed(2)},${y(row[layer.key], i).toFixed(2)}`;
    }).join(" ");
    const props = { d, fill: "none", stroke: layer.color, "stroke-width": layer.key === "duration" ? 2.6 : 1.9,
      "data-plot-series": layer.key };
    if (layer.dash) props["stroke-dasharray"] = layer.dash;
    svg.append(svgNode("path", props));
    if (valid.length === 1 || layer.observations) for (const row of valid) {
      const circle = svgNode("circle", { cx: x(Date.parse(row.date)), cy: y(row[layer.key], i), r: 3.8, fill: layer.color });
      circle.append(svgNode("title", {}, [row.date, layer.format(row[layer.key]), row[layer.source]].filter(Boolean).join(" · ")));
      svg.append(circle);
    }
  });
  for (const i of new Set(compact ? [0, rows.length - 1] : [0, Math.floor((rows.length - 1) / 2), rows.length - 1])) {
    svg.append(svgNode("text", { x: x(times[i]), y: height - 8, "text-anchor": i === 0 ? "start" : i === rows.length - 1 ? "end" : "middle" }, rows[i].date));
  }
  const slider = svgNode("line", { y1: top, y2: bottom, class: "fund-allocation-cursor" });
  svg.append(slider);
  const output = el("output", null, "fund-allocation-readout");
  let position = rows.length - 1;
  function show(index) {
    position = Math.max(0, Math.min(rows.length - 1, index));
    const time = times[position];
    onSelect?.(rows[position].date);
    slider.setAttribute("x1", x(time)); slider.setAttribute("x2", x(time));
    output.replaceChildren(el("strong", separateAxes ? `时间位置 ${rows[position].date}` : rows[position].date));
    for (const layer of layers) {
      const valueRow = separateAxes ? rows.filter(row => isNumber(row[layer.key])).reduce((a, b) =>
        !a || Math.abs(Date.parse(b.date) - time) < Math.abs(Date.parse(a.date) - time) ? b : a, null) : rows[position];
      const value = layer.format(valueRow?.[layer.key]);
      if (layer.hidden) continue;
      const item = el("span", [`${layer.label} ${value}`, separateAxes && valueRow ? `实际日期 ${valueRow.date}` : null,
        separateAxes && valueRow?.[layer.source]].filter(Boolean).join(" · "));
      item.style.color = layer.color;
      output.append(item);
    }
  }
  svg.addEventListener("pointermove", event => {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    show(times.reduce((best, time, i) => Math.abs(x(time) - p.x) < Math.abs(x(times[best]) - p.x) ? i : best, 0));
  });
  svg.addEventListener("keydown", event => {
    const target = { Home: 0, End: rows.length - 1, ArrowLeft: position - 1, ArrowRight: position + 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault(); show(target);
  });
  host.append(svg, output);
  const preferred = Date.parse(selectedDate);
  show(Number.isFinite(preferred) ? times.reduce((best, time, i) =>
    Math.abs(time - preferred) < Math.abs(times[best] - preferred) ? i : best, 0) : position);
  return host;
}

function compositionDetail(row) {
  const balance = isNumber(row.net) && isNumber(row.leverage) ? row.net * row.leverage : null;
  const measures = [
    ["股票投资", "stock"], ["基金投资", "fund"], ["固定收益投资", "fixed"], ["其中：债券", "bond"],
    ["其中：资产支持证券", "abs"], ["贵金属投资", "metal"], ["金融衍生品投资", "derivatives"],
    ["买入返售金融资产", "repo"], ["银行存款和结算备付金", "cash"], ["其他各项资产", "other"], ["总资产", "total"],
  ];
  return detailTable(["项目", "金额（元）", "占总资产"], measures.map(([label, key]) => {
    const weight = row[key];
    const value = key === "total" ? balance : key === "fund" && isNumber(row.fundAmount) ? row.fundAmount
      : isNumber(row.net) && isNumber(weight) ? row.net * weight : null;
    return [label, amount(value), pct(ratio(value, balance), 2)];
  }), "期末基金资产组合明细");
}

function distribution(rows, workspace) {
  const enhanced = workspace === "mixed-bond";
  const assets = panel(enhanced ? "资产分布" : "资产分布（季度披露）", enhanced ? "季度披露" : "占基金净值 · 每一期披露日期");
  const chart = el("div");
  const notes = el("p", null, "fund-disclosure-note");
  let basis = "nav";
  const buttons = [];
  if (enhanced) {
    const toolbar = el("div", null, "fund-allocation-basis");
    toolbar.setAttribute("role", "group");
    toolbar.setAttribute("aria-label", "资产分布显示口径");
    for (const [value, label] of [["composition", "资产构成（100%）"], ["nav", "占净值（含杠杆）"]]) {
      const pick = el("button", label, "button");
      pick.type = "button";
      pick.addEventListener("click", () => { basis = value; draw(); });
      buttons.push([value, pick]);
      toolbar.append(pick);
    }
    assets.append(toolbar);
  }
  assets.append(chart, notes);
  function draw() {
    buttons.forEach(([value, trigger]) => trigger.setAttribute("aria-pressed", String(value === basis)));
    const display = enhanced ? rows.map(row => ({ ...row, fixed: row.fixed ?? row.bond }))
      : rows.map(row => ({ ...row, bond: row.bond ?? row.fixed }));
    chart.replaceChildren(stackChart(display, enhanced ? debtLayers : topLayers, basis, enhanced ? Math.max(280, chart.clientWidth || 920) : 920, enhanced));
    notes.textContent = (basis === "composition"
      ? "按已披露分项合计归一至100%。缺项及金额覆盖率见图下读数。"
      : "配置按已取得的资产分项占基金净值绘制，杠杆可使合计超过100%。缺项处色带断开。")
      + (enhanced ? "固定收益分项缺完整合计时仅显示已取得的债券比例。" : "");
  }
  if (enhanced) {
    const detail = fold("期末基金资产组合明细");
    const field = el("label", "报告期", "fund-allocation-date");
    const select = el("select");
    select.setAttribute("aria-label", "报告期");
    for (const row of rows.slice().reverse()) {
      const option = el("option", row.date);
      option.value = row.date;
      select.append(option);
    }
    const target = el("div");
    const disclaimer = el("p", null, "fund-disclosure-note");
    const changePeriod = () => {
      const row = rows.find(item => item.date === select.value) ?? rows.at(-1);
      target.replaceChildren(compositionDetail(row));
      disclaimer.textContent = `报告期 ${row.date}。金额按同一期披露净资产与已得比例换算。债券明细属于固定收益分项，缺项显示“—”。`;
    };
    field.append(select);
    detail.append(field, target, disclaimer);
    select.addEventListener("change", changePeriod);
    changePeriod();
    assets.append(detail);
  }
  draw();
  if (enhanced && typeof ResizeObserver === "function") {
    let width = chart.clientWidth;
    const observer = new ResizeObserver(() => {
      if (!assets.isConnected) { observer.disconnect(); return; }
      if (chart.clientWidth > 0 && Math.abs(chart.clientWidth - width) > 5) { width = chart.clientWidth; draw(); }
    });
    observer.observe(chart);
  }
  return assets;
}

function concentration(holdings) {
  const quarterly = holdings?.stocks?.quarterly ?? [];
  const latest = quarterly[0];
  const full = (holdings?.stocks?.full ?? []).find(period => period.scope === "full");
  const weights = full?.rows?.map(row => row.weight).filter(isNumber).sort((a, b) => b - a);
  const top20 = weights?.length ? weights.slice(0, 20).reduce((total, value) => total + value, 0) : null;
  const remainder = isNumber(top20) && isNumber(full.metrics?.totalWeight) ? Math.max(0, full.metrics.totalWeight - top20) : null;
  const figures = panel("持股重仓集中度", "季度前十大与半年报/年报完整持仓分别计算");
  figures.append(stats([
    ["季度前十大/净资产", pct(latest?.metrics?.top10Weight), latest?.reportDate],
    ["完整披露前十大/净资产", pct(full?.metrics?.top10Weight), full?.reportDate],
    ["半年报／年报前20大股票占净值", pct(top20), full?.reportDate],
    ["前20大以外股票占净值", pct(remainder), full?.reportDate],
  ]), el("p", "季度前十大用于高频跟踪。完整持仓集中度只使用半年报／年报全部披露股票。", "fund-disclosure-note"));
  const rows = quarterly.map(report => ({ date: report.reportDate, weight: report.metrics?.top10Weight })).reverse();
  const trend = panel("季度前十大集中度趋势", "占基金净值");
  trend.append(lineChart(rows, [{ key: "weight", label: "前十大集中度", color: "#0b7774", format: pct }], "季度前十大持仓集中度变化"));
  return [figures, trend];
}

function assetFold(rows, layers) {
  const drawer = fold("资产主记录与合计核对（占净资产）");
  drawer.append(detailTable(["报告期", "买入返售", "其他资产", "已披露分项合计", "总资产/净资产", "主记录来源", "可得时间", "同日版本数"],
    rows.slice().reverse().map(row => {
      const parts = layers.map(([key]) => row[key]).filter(isNumber);
      const sum = parts.length ? parts.reduce((total, value) => total + value, 0) : null;
      return [row.date, pct(row.repo, 2), pct(row.other, 2), pct(sum, 2), pct(row.leverage, 2), row.source, row.known ?? row.announcement, blank];
    })), el("p", "各列使用显示报告期的可得记录。资产层级其他与券种其他分别展示，缺项显示“—”。", "fund-disclosure-note"));
  return drawer;
}

function historyTable(rows, active) {
  const history = panel(active ? "季度资产配置轨迹" : "历史配置、杠杆与久期", active ? "全部可得报告期" : "最近二十个报告期");
  const headers = active ? ["报告期", "合计规模", "股票", "港股", "债券", "基金投资", "现金", "公告日"]
    : ["报告期", "合计规模", "股票", "债券", "基金投资", "现金", "转债", "杠杆", "久期"];
  const rowsForTable = (active ? rows : rows.slice(-20)).slice().reverse().map(row => {
    const base = [row.date, money(row.net), pct(row.stock)];
    if (active) base.push(pct(row.hk));
    base.push(pct(row.bond), pct(row.fund), pct(row.cash));
    return active ? [...base, row.announcement ?? blank] : [...base, pct(row.convertible), unit(row.leverage, "x"), unit(row.duration, "年")];
  });
  history.append(detailTable(headers, rowsForTable));
  return history;
}

function latestDistribution(row) {
  const asset = panel("最新资产分布", "按净资产比例 · 超过100%可能来自杠杆");
  const numeric = topLayers.map(([key, label, color]) => [row[key] ?? (key === "bond" ? row.fixed : null), label, color]).filter(([value]) => isNumber(value));
  const cap = Math.max(1, ...numeric.map(row => row[0]));
  for (const [value, label, color] of numeric) {
    const entry = el("div", null, "fund-allocation-bar");
    const track = el("span");
    const fill = el("i");
    fill.style.width = `${Math.max(0, value) / cap * 100}%`;
    fill.style.background = color;
    track.append(fill);
    entry.append(el("span", label), track, el("strong", pct(value)));
    asset.append(entry);
  }
  if (!numeric.length) asset.append(el("p", "暂无匹配当前报告期的资产比例。", "fund-disclosure-note"));
  return asset;
}

function durationPlot(rows, yieldCurve, nav, pure) {
  const title = pure ? "杠杆 · 久期 · 10年期国债到期收益率" : "久期时间序列";
  const card = panel(title, pure ? undefined : "利率敏感性披露反推 · 与国债走势对照");
  const first = nav?.[0]?.date ?? rows[0].date, last = nav?.at(-1)?.date ?? rows.at(-1).date;
  const from = [first, rows[0].date].filter(day).sort()[0];
  const to = [last, rows.at(-1).date].filter(day).sort().at(-1);
  const map = new Map(rows.filter(row => isNumber(row.duration) || pure && isNumber(row.leverage)).map(row => [row.date, { ...row }]));
  const weekly = new Map();
  for (const point of yieldCurve?.points || []) {
    if (point.date < from || point.date > to || !isNumber(point.tenYear) || !pure && !isNumber(point.spreadBp)) continue;
    const time = new Date(`${point.date}T00:00:00Z`);
    const weekday = (time.getUTCDay() + 6) % 7;
    const week = time.getTime() - weekday * 86400000;
    if (!weekly.has(week) || weekly.get(week).date < point.date) weekly.set(week, point);
  }
  for (const point of weekly.values()) map.set(point.date, { ...map.get(point.date), date: point.date, yield: point.tenYear, spread: point.spreadBp });
  if (!map.size) { card.append(el("p", "暂无可用久期历史。", "fund-disclosure-note")); return card; }
  for (const date of [from, to]) if (day(date) && !map.has(date)) map.set(date, { date });
  const records = [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  const duration = { key: "duration", label: "久期反推（年）", axis: "久期（年）", color: "#b99a54",
    format: value => unit(value, "年"), source: "durationSource", observations: true };
  const rate = { key: "yield", label: pure ? "10Y国债收益率" : "10Y国债收益率（反向）", axis: pure ? "10Y（%）" : "10Y（%）↓",
    compactAxis: pure ? "10Y%" : "10Y%↓", color: "#b35342", format: value => unit(value, "%"), reverse: !pure, gap: 15 };
  const layers = pure ? [
    { key: "leverage", label: "杠杆", axis: "杠杆（倍）", color: "#17324d", format: value => unit(value, "倍"), observations: true },
    duration, rate,
  ] : [duration, rate, { key: "spread", label: "10Y−1Y期限利差", axis: "利差（bp）↑", compactAxis: "利差bp↑",
    color: "#527fa1", format: value => unit(value, "bp"), gap: 15, dash: "7 3 2 3" }];
  const chart = el("div");
  if (pure) {
    card.append(lineChart(records, layers, title, { separateAxes: true }),
      el("p", "杠杆按总资产除以净资产。久期为实际披露反推点。国债收益率是宏观利率对照。", "fund-disclosure-note"));
    return card;
  }
  const legend = el("div", null, "fund-allocation-duration-legend");
  legend.setAttribute("role", "group");
  legend.setAttribute("aria-label", "久期与国债曲线开关");
  const range = el("div", null, "fund-allocation-duration-sliders");
  const a = el("input"), b = el("input"), reset = el("button", "↺ 重置区间", "button");
  reset.type = "button";
  const limit = records.length - 1;
  let left = 0, right = limit, selectedDate = records[limit].date, plotWidth = 0;
  for (const [input, name, value] of [[a, "起始", left], [b, "结束", right]]) {
    const label = el("label", name);
    Object.assign(input, { type: "range", min: "0", max: String(limit), value: String(value) });
    label.append(input);
    range.append(label);
  }
  range.append(reset);
  const paint = () => {
    plotWidth = Math.max(340, Math.round(chart.clientWidth || 800));
    chart.replaceChildren(lineChart(records.slice(left, right + 1), layers, "久期、反向10年国债收益率与10Y减1Y利差",
      { separateAxes: true, width: plotWidth, selectedDate, onSelect: date => { selectedDate = date; } }));
    a.value = left;
    b.value = right;
  };
  for (const layer of layers) {
    const button = el("button", layer.label, "button");
    button.type = "button";
    if (layer.dash) button.classList.add("fund-allocation-legend-dashed");
    button.setAttribute("aria-pressed", "true");
    button.style.setProperty("--asset-color", layer.color);
    button.addEventListener("click", () => { layer.hidden = !layer.hidden; button.setAttribute("aria-pressed", String(!layer.hidden)); paint(); });
    legend.append(button);
  }
  a.addEventListener("input", () => { left = Math.min(a.valueAsNumber, right); paint(); });
  b.addEventListener("input", () => { right = Math.max(b.valueAsNumber, left); paint(); });
  reset.addEventListener("click", () => { left = 0; right = limit; paint(); });
  card.append(legend, chart, range, el("p", "金色点为可得披露反推值。连线连接观测。10Y使用反向百分比轴，10Y−1Y使用正常基点轴。市场取每周最后同日有效值，读数显示各自实际日期。", "fund-disclosure-note"));
  paint();
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(() => {
      if (!chart.isConnected) { observer.disconnect(); return; }
      if (chart.clientWidth > 0 && Math.abs(Math.max(340, Math.round(chart.clientWidth)) - plotWidth) > 1) paint();
    });
    observer.observe(chart);
  }
  return card;
}

function positionPanel(rows) {
  const card = panel("转债仓位与四季度波动");
  const quarter = date => Number(date.slice(0, 4)) * 4 + Math.ceil(Number(date.slice(5, 7)) / 3);
  const points = rows.map((row, i) => {
    const prior = rows.slice(Math.max(0, i - 3), i + 1);
    if (prior.length !== 4 || prior.some((value, j) => !isNumber(value.convertible) || quarter(row.date) - quarter(value.date) !== 3 - j)) return row;
    const mean = prior.reduce((total, value) => total + value.convertible, 0) / 4;
    if (mean === 0) return { ...row, zeroCV: true };
    const variance = prior.reduce((total, value) => total + (value.convertible - mean) ** 2, 0) / 3;
    return { ...row, cv: Math.sqrt(variance) / mean };
  });
  const pair = el("div", null, "fund-allocation-two");
  for (const field of [{ key: "convertible", label: "转债占净资产（%）", color: "#325e7b", format: pct },
    { key: "cv", label: "近4季度转债仓位波动系数", color: "#325e7b", format: fixed }]) {
    const column = el("div");
    column.append(el("h4", field.label), lineChart(points, [{ ...field, observations: true }], field.label));
    pair.append(column);
  }
  const drawer = fold(`历史仓位与变异系数（${points.length}期）`);
  drawer.append(detailTable(["报告期", "股票/NAV", "普通债/NAV", "转债/NAV", "总资产/NAV", "近4季度转债仓位波动系数"],
    points.slice().reverse().map(row => [row.date, pct(row.stock), isNumber(row.bond) && isNumber(row.convertible) && row.bond >= row.convertible
      ? pct(row.bond - row.convertible) : blank, pct(row.convertible), unit(row.leverage, "倍"), row.zeroCV ? "近四季均无转债持仓" : fixed(row.cv)])));
  card.append(pair, el("p", "按四个连续季度的已取得仓位计算，缺失期保留空缺。", "fund-disclosure-note"), drawer);
  return card;
}

export function allocationPanel(options = {}) {
  const { workspace, disclosure, nav, holdings, yieldCurve } = options;
  if (!["active-equity", "mixed-bond", "convertible", "pure-bond"].includes(workspace)) return null;
  const rows = allocationPeriods(options);
  const assets = rows.filter(row => ["net", "leverage", "fixed", "convertible", ...topLayers.map(layer => layer[0])].some(key => isNumber(row[key])));
  const latest = assets.find(row => row.date === disclosure?.asOf) ?? assets.at(-1);
  if (!latest) return null;
  const active = workspace === "active-equity";
  const mixed = workspace === "mixed-bond";
  const layout = el("section", null, "fund-study-wide fund-allocation");
  const intro = el("div", null, "fund-allocation-intro");
  const copy = el("div");
  copy.append(el("p", "ASSET ALLOCATION", "fund-allocation-eyebrow"), el("h2", active ? "资产配置与持股集中度" : "资产配置、杠杆与久期"));
  intro.append(copy, el("p", active ? "观察季度资产分布、股票仓位及前十大／完整持仓两套集中度口径。"
    : "配置为报告期披露快照。杠杆按总资产／净资产计算，久期来自利率敏感性披露。"));
  const lastDuration = rows.findLast(row => isNumber(row.duration));
  const metrics = [["配置报告期", latest.date], ["合计规模", money(latest.net)]];
  if (active) metrics.push(["股票仓位", pct(latest.stock)], ["港股仓位", pct(latest.hk)], ["债券仓位", pct(latest.bond)], ["现金仓位", pct(latest.cash)]);
  else metrics.push(["杠杆", unit(latest.leverage, "x"), "总资产/净资产"], ["久期", unit(lastDuration?.duration, "年"), lastDuration?.date || "暂无数据"]);
  layout.append(intro, stats(metrics), assetFold(assets, mixed ? debtLayers : topLayers), distribution(assets, workspace));
  if (active && holdings) layout.append(...concentration(holdings));
  if (mixed) {
    const two = el("div", null, "fund-allocation-two");
    const trend = panel("五类资产仓位演变", "各类资产金额／基金净值");
    trend.append(lineChart(assets.map(row => ({ ...row, fixed: row.fixed ?? row.bond })), debtLayers.map(([key, label, color]) =>
      ({ key, label, color, format: pct })), "五类资产占净值历史"));
    two.append(trend, durationPlot(rows, yieldCurve, nav, false));
    layout.append(two);
    const drawer = fold("持股重仓集中度");
    drawer.append(...concentration(holdings));
    layout.append(drawer, positionPanel(assets));
  } else {
    if (workspace === "pure-bond") layout.append(durationPlot(rows, yieldCurve, nav, true));
    layout.append(latestDistribution(latest), historyTable(assets, active));
    if (workspace === "convertible") layout.append(positionPanel(assets));
  }
  return layout;
}
