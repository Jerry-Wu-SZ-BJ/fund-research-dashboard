const count = new Intl.NumberFormat("zh-CN");
const missing = "—";
const periodButtons = [["short", "1w", "近一周"], ["medium", "1m", "近一月"], ["long", "3m", "近三月"]];
const palette = ["#415571", "#a17744", "#716989", "#547453", "#986267", "#6d7c85"];
const groupNames = ["Q1 · 涨幅前列", "Q2", "Q3", "Q4", "Q5 · 涨幅末列"];
const marketState = { query: "", shanghai: false, details: new Map() };

const number = (value, digits = 2) => Number.isFinite(value) ? value.toFixed(digits) : missing;
const pct = (value, digits = 2, signed = false) => Number.isFinite(value)
  ? `${signed && value > 0 ? "+" : ""}${(value * 100).toFixed(digits)}%` : missing;
const qty = value => Number.isFinite(value) ? count.format(value) : missing;
const shortType = name => String(name ?? "").replace(/型(证券投资)?基金$|基金$/g, "");
const colorKind = n => n < 0 ? "down" : n > 0 ? "up" : "";
const median = values => {
  const ordered = values.filter(Number.isFinite).sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length ? (ordered[middle] + ordered[Math.floor((ordered.length - 1) / 2)]) / 2 : null;
};

function svgNode(tag, attrs, content) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  if (content !== undefined) element.textContent = content;
  return element;
}

function disclosure(ui, label, key) {
  const details = ui.node("details", "pure-disclosure");
  if (key) {
    details.open = marketState.details.get(key) === true;
    details.addEventListener("toggle", () => marketState.details.set(key, details.open));
  }
  details.append(ui.node("summary", null, label));
  return details;
}

function chip(ui, text) {
  const button = ui.node("button", "button", text);
  button.type = "button";
  return button;
}

function valueLine(ui, label, value, style) {
  const line = ui.node("div", "pure-value-line");
  line.append(ui.node("span", null, label), ui.node("strong", style || null, value));
  return line;
}

function scale(values, includeZero = false) {
  const low = Math.min(...values, ...(includeZero ? [0] : []));
  const high = Math.max(...values, ...(includeZero ? [0] : []));
  const raw = (high - low || Math.max(Math.abs(low) * .12, .0001)) / 4;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find(v => v >= raw / base) || 10) * base;
  const start = Math.floor(low / step) * step;
  const stop = Math.max(start + step, Math.ceil(high / step) * step);
  return { start, stop, ticks: Array.from({length: Math.round((stop - start) / step) + 1}, (_, i) => start + i * step) };
}

export function linesChart(ui, series, options = {}) {
  const node = ui.node;
  const host = node("div", options.history ? "pure-history-chart" : "pure-index-plot");
  const usable = series.map((series, i) => ({ ...series, color: series.color || palette[i % palette.length],
    format: series.format || options.format || (value => pct(value, 2, true)),
    values: new Map((series.points || []).filter(point => point.date && Number.isFinite(point.value)).map(point => [point.date, point.value])) }))
    .filter(series => series.values.size > 1);
  const dates = [...new Set(usable.flatMap(line => [...line.values.keys()]))].sort();
  if (dates.length < 2) {
    host.append(node("p", "profile-context", "这个区间暂无足够的有效观测。"));
    return host;
  }
  const width = options.history ? 1060 : 540, height = options.history ? 265 : 200;
  const x0 = options.history ? 62 : 53, x1 = width - (options.history ? 150 : 25), y0 = 13, y1 = height - 26;
  const x = index => x0 + (x1 - x0) * index / (dates.length - 1);
  const shared = scale(usable.flatMap(line => [...line.values.values()]), !options.history);
  const bounds = usable.map(line => options.history ? scale([...line.values.values()]) : shared);
  const y = (value, i) => y1 - (value - bounds[i].start) / (bounds[i].stop - bounds[i].start) * (y1 - y0);

  const graphic = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, tabindex: 0, role: "slider",
    "aria-label": options.aria || "指数走势，逐交易日查看", "aria-valuemin": 1, "aria-valuemax": dates.length });
  const formatAxis = options.history ? usable[0].format : value => `${Number((value * 100).toFixed(2))}%`;
  const yTicks = bounds[0].ticks.map(value => {
    const ordinate = y(value, 0);
    const text = svgNode("text", { x: x0 - 6, y: ordinate + 4, "text-anchor": "end" }, formatAxis(value));
    graphic.append(svgNode("line", { x1: x0, x2: x1, y1: ordinate, y2: ordinate, class: Math.abs(value) < 1e-10 ? "zero" : "grid" }), text);
    return [ordinate, text];
  });
  const xTicks = [];
  if (options.history) {
    usable.slice(1).forEach((line, j) => {
      const i = j + 1;
      const axisX = x1 + 9 + j * 44;
      for (const tick of [bounds[i].start, (bounds[i].start + bounds[i].stop) / 2, bounds[i].stop]) {
        graphic.append(svgNode("text", { x: axisX, y: y(tick, i) + 4, fill: line.color }, line.format(tick)));
      }
    });
  }
  for (const i of new Set([0, Math.round((dates.length - 1) / 3), Math.round((dates.length - 1) * 2 / 3), dates.length - 1])) {
    const pixel = x(i);
    const tick = svgNode("text", { x: pixel, y: height - 5, "text-anchor": "middle" }, options.history ? dates[i] : dates[i].slice(5));
    xTicks.push([pixel, tick]); graphic.append(tick);
  }
  usable.forEach((line, i) => {
    const draw = dates.map((date, index) => line.values.has(date) ? `${x(index).toFixed(2)},${y(line.values.get(date), i).toFixed(2)}` : null).filter(Boolean);
    graphic.append(svgNode("polyline", { points: draw.join(" "), fill: "none", stroke: line.color,
      "stroke-width": options.history ? 2 : 2.3, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  });
  const guides = svgNode("g", { class: "pure-guides", visibility: "hidden", "pointer-events": "none" });
  const vertical = svgNode("line", { y1: y0, y2: y1 });
  const horizontal = svgNode("line", { x1: x0, x2: x1 });
  const dots = usable.map(line => svgNode("circle", { r: 4, fill: line.color, stroke: "white", "stroke-width": 1.5 }));
  guides.append(vertical, horizontal, ...dots);
  const dateGuide = svgNode("g", {});
  const valueGuide = svgNode("g", {});
  const dateGuideText = svgNode("text", { y: 12, "text-anchor": "middle" });
  const valueGuideText = svgNode("text", { x: 48, y: 4, "text-anchor": "end" });
  dateGuide.append(svgNode("rect", { x: -32, y: 0, width: 64, height: 17, rx: 3 }), dateGuideText);
  valueGuide.append(svgNode("rect", { x: 0, y: -8, width: 51, height: 16, rx: 3 }), valueGuideText);
  if (!options.history) guides.append(dateGuide, valueGuide);
  graphic.append(guides);

  const caption = node("p", "pure-caption", options.history ? null : `${dates[0]} 至 ${dates.at(-1)} · 从起点收盘起累计涨跌`);
  const readout = node("div", "pure-index-readout");
  const dateLine = node("div", "pure-index-date");
  const title = node("strong");
  const date = node("time");
  dateLine.append(title, date);
  const values = node("ul", "pure-index-values");
  const figures = usable.map(line => {
    const row = node("li");
    const label = node("span", null, line.name);
    label.style.setProperty("--index-color", line.color);
    const value = node("b");
    row.append(label, value);
    values.append(row);
    return value;
  });
  readout.append(dateLine, values);
  let index = dates.length - 1, drag = null;
  function show(next, active, pointerY) {
    index = Math.min(dates.length - 1, Math.max(0, next));
    const day = dates[index];
    title.textContent = active ? "十字线读数" : options.history ? "区间末值" : "区间收盘";
    date.textContent = day;
    date.dateTime = day;
    vertical.setAttribute("x1", x(index));
    vertical.setAttribute("x2", x(index));
    guides.setAttribute("visibility", active ? "visible" : "hidden");
    let closest = Infinity, ordinate = y0, nearest = -1;
    usable.forEach((line, i) => {
      const value = line.values.get(day);
      figures[i].textContent = line.format(value);
      figures[i].className = options.history ? "" : colorKind(value);
      dots[i].setAttribute("visibility", Number.isFinite(value) && active ? "visible" : "hidden");
      if (!Number.isFinite(value)) return;
      const yy = y(value, i);
      dots[i].setAttribute("cx", x(index)); dots[i].setAttribute("cy", yy);
      const distance = Number.isFinite(pointerY) ? Math.abs(yy - pointerY) : i;
      if (distance < closest) { closest = distance; ordinate = yy; nearest = i; }
    });
    dots.forEach((dot, i) => dot.setAttribute("r", i === nearest ? 5.4 : 4));
    horizontal.setAttribute("y1", ordinate);
    horizontal.setAttribute("y2", ordinate);
    if (!options.history && nearest >= 0) {
      const pixel = Math.min(x1 - 8, Math.max(x0 + 6, x(index)));
      dateGuide.setAttribute("transform", `translate(${pixel},179)`);
      valueGuide.setAttribute("transform", `translate(0,${ordinate})`);
      dateGuideText.textContent = day.slice(5);
      valueGuideText.textContent = figures[nearest].textContent;
      for (const [position, tick] of xTicks) tick.setAttribute("visibility", active && Math.abs(position - pixel) < 54 ? "hidden" : "visible");
      for (const [position, tick] of yTicks) tick.setAttribute("visibility", active && Math.abs(position - ordinate) < 16 ? "hidden" : "visible");
    }
    graphic.setAttribute("aria-valuenow", index + 1);
    graphic.setAttribute("aria-valuetext", [day, ...usable.map((line, i) => `${line.name} ${figures[i].textContent}`)].join("，"));
  }
  function pointer(event) {
    const matrix = graphic.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    show(Math.round((point.x - x0) / (x1 - x0) * (dates.length - 1)), true, point.y);
  }
  graphic.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = e.pointerId; graphic.setPointerCapture(drag); pointer(e);
  });
  graphic.addEventListener("pointermove", e => { if (e.pointerType === "mouse" || drag === e.pointerId) pointer(e); });
  graphic.addEventListener("pointerup", e => { if (drag === e.pointerId) { pointer(e); drag = null; } });
  graphic.addEventListener("pointercancel", () => { drag = null; show(dates.length - 1, false); });
  graphic.addEventListener("pointerleave", () => { if (drag === null) show(dates.length - 1, false); });
  graphic.addEventListener("focus", () => show(index, true));
  graphic.addEventListener("blur", () => show(dates.length - 1, false));
  graphic.addEventListener("keydown", e => {
    const target = { Home: 0, End: dates.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1, Escape: dates.length - 1 }[e.key];
    if (target === undefined) return;
    e.preventDefault(); show(target, e.key !== "Escape");
  });
  show(index, false);
  host.append(caption, readout, graphic);
  return host;
}

function lookup(ui, report, fundLink) {
  const root = ui.node("div", "pure-lookup-block");
  const form = ui.node("form", "pure-lookup");
  const label = ui.node("label", null, "我的基金在什么位置？");
  const input = ui.node("input");
  input.type = "search"; input.id = "pure-lookup"; input.autocomplete = "off";
  input.placeholder = "输入基金名称或代码"; input.value = marketState.query; label.htmlFor = input.id;
  const example = chip(ui, "试查 000015");
  const result = ui.node("div", "pure-lookup-result");
  result.setAttribute("aria-live", "polite");
  const match = text => {
    marketState.query = text;
    result.replaceChildren();
    const query = text.trim().toLowerCase();
    result.hidden = !query;
    if (!query) return;
    const candidates = (report.funds || []).filter(row =>
      String(row.code || "").toLowerCase().includes(query) || String(row.name || "").toLowerCase().includes(query));
    const found = candidates.find(row => row.code?.toLowerCase() === query || row.code?.split(".")[0] === query)
      || (candidates.length === 1 ? candidates[0] : null);
    if (!found) {
      result.textContent = candidates.length ? `匹配 ${qty(candidates.length)} 只。 ` : "当前分类、所选区间的有效样本中没有匹配基金。可尝试简称、六位代码或切换分类。";
      for (const row of candidates.slice(0, 6)) {
        const button = chip(ui, `${row.name} · ${row.code}`);
        button.addEventListener("click", () => { input.value = row.code; match(input.value); });
        result.append(button);
      }
      return;
    }
    const ratio = Math.max(0, (found.rank - 1) / report.n);
    const band = Math.min(4, Math.floor(ratio * 5));
    const label = ["前20%", "前20%～40%", "中间20%", "后20%～40%", "后20%"][band];
    const gap = found.ret - report.median;
    const link = ui.node("a", null, "查看基金详情 →");
    link.href = fundLink(found.code);
    result.append(ui.node("strong", null, found.name), ` · ${found.code}　区间收益 `,
      ui.node("strong", colorKind(found.ret), pct(found.ret, 2, true)), "，位于",
      ui.node("strong", null, label), `。比纯债基金中位数${gap >= 0 ? "高" : "低"} ${number(Math.abs(gap) * 100)} 个百分点。　`, link);
  };
  form.addEventListener("submit", e => { e.preventDefault(); match(input.value); });
  input.addEventListener("input", () => match(input.value));
  example.addEventListener("click", () => { input.value = "000015"; match(input.value); });
  form.append(label, input, example); root.append(form, result); match(input.value);
  return root;
}

function indexPanel(ui, report) {
  const panel = ui.panel("综合债市、国债与企业债走势");
  const check = ui.node("input"); check.type = "checkbox"; check.checked = marketState.shanghai;
  const label = ui.node("label", "pure-index-option");
  label.append(check, " 对照上证指数");
  const benchmarks = report.benchmarks || (report.series || []).slice(1).map(row => ({ ...row, kind: "main" }));
  check.disabled = !benchmarks.some(index => index.kind === "optional");
  const graphic = ui.node("div");
  const paint = () => {
    const shown = benchmarks.filter(index => index.kind === "main" || (check.checked && index.kind === "optional"));
    graphic.replaceChildren(linesChart(ui, shown));
  };
  check.addEventListener("change", () => { marketState.shanghai = check.checked; paint(); });
  panel.append(label, graphic, ui.node("p", "pure-caption", "移动鼠标、在图中横向拖动或使用 ← → 键，查看同一天的累计涨跌。"));
  const extra = disclosure(ui, "更多债券指数", "other-indexes");
  const list = benchmarks.filter(index => index.kind === "extra");
  for (const index of list) {
    const end = index.points?.at(-1);
    extra.append(valueLine(ui, `${index.name} · 区间收盘`, pct(end?.value, 2, true), colorKind(end?.value)));
  }
  if (!list.length) extra.append(ui.node("p", "profile-context", "本区间暂无更多可核对的债券指数。"));
  panel.append(extra); paint();
  return panel;
}

function subgroupPanel(ui, report, curve) {
  const panel = ui.panel("短债和中长期纯债都这样吗？");
  panel.append(ui.node("p", "pure-caption", "基金按正式站子类分别统计。"));
  for (const group of report.subgroups || []) panel.append(valueLine(ui, shortType(group.name),
    `${pct(group.median, 2, true)} · ${group.up ?? Math.round(group.positive * group.n)}/${group.n} 只上涨`, colorKind(group.median)));
  const points = curve?.points || [];
  const start = points.find(point => point.date === report.start);
  const end = points.find(point => point.date === report.end);
  panel.append(ui.node("hr", "pure-rule"), valueLine(ui, "1 年国债收益率", Number.isFinite(end?.oneYear) ? `${number(end.oneYear, 3)}%` : missing),
    valueLine(ui, "10 年国债收益率", Number.isFinite(end?.tenYear) ? `${number(end.tenYear, 3)}%` : missing));
  if (Number.isFinite(start?.tenYear) && Number.isFinite(end?.tenYear)) panel.append(ui.node("p", "pure-caption",
    `10 年期收益率从 ${number(start.tenYear, 3)}% 变至 ${number(end.tenYear, 3)}%，变动 ${number((end.tenYear - start.tenYear) * 100)} 个基点。其他条件相同时，利率上行对久期较长债券的价格影响更大。`));
  return panel;
}

function fact(ui, label, value, unit, detail) {
  const card = ui.node("div", "pure-fact");
  const number = ui.node("strong", null, value);
  if (unit && value !== missing) number.append(ui.node("small", null, unit));
  card.append(ui.node("div", null, label), number, ui.node("small", "pure-fact-detail", detail || ""));
  return card;
}

function referenceTable(ui, title, columns, rows) {
  return ui.table(title, columns.map(([key, label]) => ({key, label})), rows);
}

function marketDuration(ui, report, group) {
  const rankPanel = ui.panel("收益靠前的纯债基金，期初久期有多长？");
  rankPanel.append(ui.node("p", "pure-caption", "久期为区间起点的净值模型估计，单位为年。每格显示中位数，下方为有效只数 / 组内总数。"));
  rankPanel.append(referenceTable(ui, "收益分组与持仓指标",
    [["name", "收益分组"], ["n", "组内只数"], ["ret", "收益中位数"], ["duration", "期初估计久期"]],
    (report.durationGroups || []).map(row => {
      const cell = ui.node("div", "pure-cell-stat");
      cell.append(ui.node("strong", null, Number.isFinite(row.duration) ? `${number(row.duration)} 年` : "暂无数据"),
        ui.node("small", null, `有效 ${qty(row.durationN)} / ${qty(row.n)} 只`));
      return { name: row.name, n: qty(row.n), ret: pct(row.median, 2, true), duration: cell };
    })));
  rankPanel.append(ui.node("p", "pure-caption", "净值对利率的敏感程度可用于解释不同基金为何涨跌有别。估计久期与实际持仓久期可能有差异。"));
  const paired = ui.panel("纯债基金的久期拉长还是缩短？");
  const data = report.weightedDuration;
  const rows = (data?.groups || []).map(row => ({
    name: row.name, start: number(row.start, 3), end: number(row.end, 3),
    change: Number.isFinite(row.start) && Number.isFinite(row.end) ? number(row.end - row.start, 3) : missing,
    n: `${qty(row.n)} / ${qty(row.total)}`,
  }));
  if (rows.length) paired.append(ui.node("p", "pure-caption", `${report.start} 至 ${report.end} · 单产品同两端配对 · 报告期 ${data.asOf || missing} · 净资产加权（年）`),
    referenceTable(ui, "纯债基金久期变化", [["name", "基金范围"], ["start", "期初久期"], ["end", "期末久期"], ["change", "变化"], ["n", "有效 / 候选"]], rows));
  else if (report.durationChange?.n) paired.append(ui.node("p", "pure-caption",
    `${report.durationChange.start} 至 ${report.durationChange.end} · 当前可核验的等权配对为 ${qty(report.durationChange.n)} 只，久期变化中位数 ${number(report.durationChange.medianChange, 3)} 年。`));
  else paired.append(ui.node("p", "pure-caption", "本区间暂无同时具备两端久期与可比规模的基金。"));
  paired.append(ui.node("p", "pure-caption", "久期越长，利率变动对净值的影响通常越大。数值来自每日净值模型，缺少规模或任一端估算的基金不参与加权。"));
  const verification = disclosure(ui, "历史估算与披露参照相差多少？", "duration-verification");
  const evidence = group.durationResearch?.disclosureEvidence;
  if (evidence?.periods?.length) verification.querySelector("summary").textContent =
    `估算与实际披露相差多少？（至 ${evidence.periods.at(-1).date}）`;
  const validation = (evidence?.periods || []).slice().reverse().map(row => ({ ...row, bondN: qty(row.bondN), extendedN: qty(row.extendedN),
    bondBias: Number.isFinite(row.bondBias) ? `${number(row.bondBias, 3)} 年` : missing,
    extendedBias: Number.isFinite(row.extendedBias) ? `${number(row.extendedBias, 3)} 年` : missing }));
  if (validation.length) verification.append(referenceTable(ui, "历史估算与披露参照",
    [["date", "报告期"], ["bondN", "原报告复核只数"], ["bondBias", "久期偏差"], ["extendedN", "扩展字段只数"], ["extendedBias", "扩展字段偏差"]], validation));
  else verification.append(ui.node("p", "pure-caption", "当前发布版本暂无通过核对的同口径历史对照表。"));
  for (const note of Array.isArray(evidence?.notes) ? evidence.notes : [evidence?.notes].filter(Boolean)) {
    verification.append(ui.node("p", "pure-caption", note));
  }
  paired.append(verification);
  return [rankPanel, paired];
}

function selector(ui, label, name, options, selected) {
  const element = ui.node("select");
  element.setAttribute("aria-label", name);
  for (const [value, title] of options) {
    const item = ui.node("option", null, title); item.value = value; item.selected = value === selected; element.append(item);
  }
  const field = ui.node("label", null, label);
  field.append(element);
  return { field, element };
}

function tiedRanks(values) {
  const ordered = values.map((value, index) => ({value, index})).sort((a, b) => a.value - b.value);
  const ranks = new Array(values.length);
  for (let i = 0; i < ordered.length;) {
    let end = i + 1;
    while (end < ordered.length && ordered[end].value === ordered[i].value) end++;
    for (let k = i; k < end; k++) ranks[ordered[k].index] = (i + end + 1) / 2;
    i = end;
  }
  return ranks;
}

function rankCorrelation(rows) {
  if (rows.length < 3) return null;
  const rx = tiedRanks(rows.map(row => row.ret)), ry = tiedRanks(rows.map(row => row.duration));
  const center = (rows.length + 1) / 2;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < rows.length; i++) {
    const x = rx[i] - center, y = ry[i] - center;
    xy += x * y; xx += x * x; yy += y * y;
  }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : null;
}

export function summarizeDurationWindow(window, type, moment, statistic) {
  const rows = (window?.rows || []).filter(row => type === "all" || shortType(row.sector ?? row.bondType) === type);
  const returnRows = rows.filter(row => Number.isFinite(row.ret));
  const selected = returnRows.map(row => ({...row, duration: row[moment === "final" ? "d1" : "d0"]}))
    .filter(row => Number.isFinite(row.duration)).sort((a, b) => b.ret - a.ret || a.code.localeCompare(b.code));
  const bins = Array.from({length: 5}, () => []);
  let first = 0;
  selected.forEach((row, i) => {
    if (i === 0 || selected[i - 1].ret !== row.ret) first = i;
    bins[Math.floor(first * 5 / selected.length)].push(row);
  });
  const groups = bins.map((bin, i) => ({ label: groupNames[i], rows: bin,
    ret: median(bin.map(row => row.ret)), duration: statistic === "mean" && bin.length
      ? bin.reduce((sum, row) => sum + row.duration, 0) / bin.length : median(bin.map(row => row.duration)) }));
  return { groups, total: rows.length, n: selected.length, rho: rankCorrelation(selected),
    missStart: rows.filter(row => !(row.navMask & 1)).length, missEnd: rows.filter(row => !(row.navMask & 2)).length,
    returnN: returnRows.length, missDuration: returnRows.length - selected.length,
    difference: Number.isFinite(groups[0].duration) && Number.isFinite(groups[4].duration) ? groups[0].duration - groups[4].duration : null };
}

function bars(ui, results, names, openRow, width) {
  const w = Math.max(620, Math.min(1120, Math.round(width || 920)));
  const height = 320, left = 44, right = w - 12, top = 32, bottom = height - 84;
  const graphic = svgNode("svg", {viewBox: `0 0 ${w} ${height}`, role: "img", "aria-label": `${names.join("与")}的五组估计久期对比`});
  const values = results.flatMap(result => result.groups.map(group => group.duration)).filter(Number.isFinite);
  const range = scale(values.length ? values : [0, 1], true);
  const tickSize = range.ticks[1] - range.ticks[0];
  const tickPrecision = Array.from({ length: 6 }, (_, i) => i).find(i => Math.abs(tickSize * 10 ** i - Math.round(tickSize * 10 ** i)) < 1e-7) ?? 5;
  const y = v => bottom - (v - range.start) * (bottom - top) / (range.stop - range.start);
  const step = (right - left) / 5, barWidth = Math.min(48, step * .25);
  graphic.append(svgNode("text", {x: left, y: 14}, "久期 · 年"));
  for (const value of range.ticks) graphic.append(svgNode("line", {x1: left, x2: right, y1: y(value), y2: y(value), class: "grid"}),
    svgNode("text", {x: left - 8, y: y(value) + 4, "text-anchor": "end"}, number(value, tickPrecision)));
  for (let i = 0; i < 5; i++) {
    const center = left + (i + .5) * step;
    results.forEach((result, j) => {
      const group = result.groups[i], value = group.duration, x = center + (j === 0 ? -barWidth - 4 : 4);
      const label = `${names[j]} · ${group.label} · ${number(value)} 年 · ${qty(group.rows.length)} 只 · 收益中位数 ${pct(group.ret, 3)}`;
      const button = svgNode("g", {role: "button", tabindex: 0, "aria-label": label});
      const exists = Number.isFinite(value);
      const position = exists ? Math.min(y(value), y(0)) : y(0);
      button.append(svgNode("title", {}, label),
        svgNode("rect", { x, y: position, width: barWidth, rx: 3, height: exists ? Math.max(Math.abs(y(value) - y(0)), 1) : 0, class: j ? "other" : "main" }),
        svgNode("rect", {x: x - 3, y: top - 8, width: barWidth + 6, height: bottom - top + 16, fill: "transparent"}),
        svgNode("text", {x: x + barWidth / 2, y: Math.max(top - 7, position - 8), "text-anchor": "middle", class: "bar-value"}, number(value)));
      button.addEventListener("click", () => openRow(j, i));
      button.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openRow(j, i); } });
      graphic.append(button);
    });
    const [a, b] = results.map(result => result.groups[i]);
    graphic.append(svgNode("text", { x: center, y: bottom + 24, "text-anchor": "middle", class: "bar-group" }, groupNames[i]),
      svgNode("text", { x: center, y: bottom + 44, "text-anchor": "middle" }, `主 ${qty(a.rows.length)}只 ／ 对 ${qty(b.rows.length)}只`),
      svgNode("text", { x: center, y: bottom + 63, "text-anchor": "middle" }, `${pct(a.ret, 3)} ／ ${pct(b.ret, 3)}`));
  }
  const outer = ui.node("div", "pure-duration-bars"); outer.append(graphic);
  return outer;
}

function twoWindows(ui, research, fundLink) {
  const panel = ui.panel("涨幅靠前的基金久期更长吗");
  panel.classList.add("pure-window-panel");
  panel.append(ui.node("p", "pure-caption", "两窗口各自按复权净值涨幅分为五组，并排比较久期。"));
  const options = (research.windowOptions || []).map(item => [item.key, item.label]);
  if (options.length < 2) {
    panel.append(ui.node("p", "pure-caption", "本版本没有已核对的双窗口久期样本。"));
    return panel;
  }
  const [first, second] = options.map(([id]) => id);
  const types = [["all", "全部纯债基金"], ...(research.types || ["中长期纯债", "短期纯债"]).map(type => [type, type])];
  const controls = ui.node("div", "pure-window-controls");
  const main = selector(ui, "收益窗口", "主收益窗口", options, first);
  const other = selector(ui, "对比窗口", "对比收益窗口", options, second);
  const basis = selector(ui, "时间口径", "比较时间口径", [["calendar", "自然日口径"], ["trading", "交易日口径"]], "calendar");
  const type = selector(ui, "基金类型", "比较基金类型", types, "all");
  const moment = selector(ui, "久期时点", "比较久期时点", [["initial", "期初：收益区间起点"], ["final", "期末：收益区间终点"]], "initial");
  const statistic = selector(ui, "汇总统计", "久期汇总统计", [["median", "中位数"], ["mean", "平均数"]], "median");
  controls.append(...[main, other, basis, type, moment, statistic].map(item => item.field));

  const dates = ui.node("div", "pure-window-dates");
  const summary = ui.node("div", "pure-window-summaries");
  const legend = ui.node("div", "pure-window-legend");
  const chart = ui.node("div");
  const quality = disclosure(ui, "样本与计算口径");
  quality.classList.add("pure-window-quality");
  const qualityTable = ui.node("div");
  quality.append(qualityTable, ui.node("p", "pure-caption", "两个窗口独立选取可比基金并排序。净值或所选久期端点缺失即排除，收益相同的基金保留在同一组。"),
    ui.node("p", "pure-caption", "自然日目标是非交易日时，使用之前最近的估计交易日。收益等于期末复权净值除以期初复权净值减一。秩相关使用同一批有效基金。"));
  const details = disclosure(ui, "基金明细");
  details.classList.add("pure-window-details");
  const tableFilters = ui.node("div", "pure-detail-options");
  const detailWindow = selector(ui, "窗口", "明细窗口", [["0", "主窗口"], ["1", "对比窗口"]], "0");
  const detailGroup = selector(ui, "分组", "明细涨幅分组", groupNames.map((label, i) => [String(i), label]), "0");
  const tableHost = ui.node("div");
  tableFilters.append(detailWindow.field, detailGroup.field); details.append(tableFilters, tableHost);
  panel.append(controls, dates, summary, legend, chart,
    ui.node("p", "pure-caption", "每组依次列出主／对窗口只数与收益中位数。相同涨幅不拆组，五组人数可能不等。点柱形可看该组基金。"), quality, details);

  let results = [], windows = [], labels = [], page = 0;
  const drawChart = () => chart.replaceChildren(bars(ui, results, labels, openRow, chart.clientWidth));
  function detailRows() {
    if (!details.open || !results.length) return;
    const side = Number(detailWindow.element.value);
    const group = results[side].groups[Number(detailGroup.element.value)];
    const size = 50, pages = Math.max(1, Math.ceil(group.rows.length / size));
    page = Math.min(page, pages - 1);
    tableHost.replaceChildren(ui.node("p", "pure-caption",
      `${labels[side]} · ${windows[side]?.start || missing}—${windows[side]?.end || missing} · ${group.label} · ${qty(group.rows.length)} 只`));
    const rows = group.rows.slice(page * size, (page + 1) * size).map(row => {
      const fund = ui.node("div", "pure-cell-stat");
      const link = ui.node("a", null, row.name || row.code);
      const url = new URL(fundLink(row.code), location.href);
      url.searchParams.set("tab", "alloc");
      link.href = url.href;
      fund.append(link, ui.node("small", null, row.code));
      return {fund, ret: pct(row.ret, 3), duration: `${number(row.duration, 3)} 年`, type: shortType(row.sector || row.bondType)};
    });
    if (rows.length) tableHost.append(referenceTable(ui, "基金明细", [["fund", "基金"], ["ret", "区间收益"],
      ["duration", `${moment.element.value === "final" ? "期末" : "期初"}久期`], ["type", "类型"]], rows));
    else tableHost.append(ui.node("p", "pure-caption", "本组没有可比基金。"));
    const pagination = ui.node("div", "pure-window-paging");
    const previous = chip(ui, "上一页"), next = chip(ui, "下一页");
    previous.disabled = page === 0; next.disabled = page + 1 >= pages;
    previous.addEventListener("click", () => { page--; detailRows(); });
    next.addEventListener("click", () => { page++; detailRows(); });
    pagination.append(previous, ui.node("span", null, `${page + 1} / ${pages} · 每页50只`), next);
    tableHost.append(pagination);
  }
  function openRow(side, index) {
    detailWindow.element.value = String(side);
    detailGroup.element.value = String(index);
    page = 0; details.open = true; detailRows();
  }
  function update() {
    const fields = [main.element, other.element];
    windows = fields.map(select => research.windows?.[`${basis.element.value}_${select.value}`]);
    labels = fields.map((select, i) => `${i ? "对比窗口" : "主窗口"} · ${select.selectedOptions[0]?.textContent}`);
    results = windows.map(window => summarizeDurationWindow(window, type.element.value, moment.element.value, statistic.element.value));
    const typeLabel = moment.element.value === "final" ? "期末" : "期初";
    const statLabel = statistic.element.value === "mean" ? "平均数" : "中位数";
    dates.replaceChildren(...results.map((result, i) => {
      const line = ui.node("div");
      line.append(ui.node("strong", null, labels[i]), ui.node("span", null, windows[i] ?
        `${windows[i].start} → ${windows[i].end} · ${qty(windows[i].tradingIntervals)}个交易日区间 · 可比 ${qty(result.n)} / ${qty(result.total)}只${basis.element.value === "calendar" && windows[i].requestedStart && windows[i].requestedStart !== windows[i].start ? ` · 自然日目标 ${windows[i].requestedStart}` : ""}` : "无可比窗口"));
      return line;
    }));
    summary.replaceChildren(...results.map((row, i) => {
      const section = ui.node("section", i ? "other" : "main");
      const leaders = ui.node("p");
      const trailing = ui.node("span", null, "涨幅末列 ");
      trailing.append(ui.node("b", null, `${number(row.groups[4].duration, 3)}年`));
      leaders.append("涨幅前列", ui.node("strong", "pure-leader", `${number(row.groups[0].duration, 3)}年`), trailing);
      section.append(ui.node("h4", null, labels[i]), leaders, ui.node("small", null,
        `${typeLabel}久期${statLabel} · 首尾差 ${number(row.difference, 3)}年 · 秩相关 ${number(row.rho, 3)}`));
      return section;
    }));
    legend.replaceChildren(...results.map((result, i) =>
      ui.node("span", i ? "other" : "main", `${labels[i]} · ${qty(result.n)}只`)));
    drawChart();
    qualityTable.replaceChildren(...results.map((row, i) => {
      const line = ui.node("p");
      line.append(ui.node("b", null, labels[i]), `：所选类型 ${qty(row.total)}只。起点净值缺失 ${qty(row.missStart)}只、终点净值缺失 ${qty(row.missEnd)}只（可能重叠）。净值两端齐全 ${qty(row.returnN)}只，其中所选时点久期缺失 ${qty(row.missDuration)}只，最终可比 ${qty(row.n)}只。`);
      return line;
    }));
    page = 0; detailRows();
  }
  controls.addEventListener("change", update);
  tableFilters.addEventListener("change", () => { page = 0; detailRows(); });
  details.addEventListener("toggle", detailRows);
  update();
  if (typeof ResizeObserver === "function") {
    let lastWidth = chart.clientWidth;
    const chartObserver = new ResizeObserver(() => {
      const width = chart.clientWidth;
      if (!chart.isConnected) { chartObserver.disconnect(); return; }
      if (width > 0 && Math.abs(lastWidth - width) > 8) { lastWidth = width; drawChart(); }
    });
    chartObserver.observe(chart);
  }
  return panel;
}

function durationHistoryGraphic(series, from, to, width) {
  const height = 290, left = 43, right = width - (width < 600 ? 104 : 136), top = 29, bottom = height - 29;
  const first = Date.parse(from), last = Date.parse(to);
  const x = t => left + (t - first) / (last - first || 1) * (right - left);
  const rows = series.map(line => ({ ...line, points: line.points.filter(p => p.date >= from && p.date <= to) }));
  const axes = [
    { key: "duration", label: "久期（年）", color: "#9c7642", labelX: left, textX: left - 6, align: "end", labelAlign: "start", digits: 2 },
    { key: "yield", label: "10Y（%）↓", color: "#b35342", labelX: right + 7, textX: right + 8, align: "start", labelAlign: "start", digits: 2 },
    { key: "spread", label: "利差（bp）↑", color: "#527fa1", labelX: width - 2, textX: width - 2, align: "end", labelAlign: "end", digits: 0 },
  ];
  for (const axis of axes) {
    const values = rows.filter(line => line.axis === axis.key).flatMap(line => line.points.map(p => p.value));
    if (!values.length) continue;
    const low = Math.min(...values), high = Math.max(...values);
    const pad = (high - low) * .08 || .1;
    axis.low = axis.key === "duration" ? Math.max(0, low - pad) : low - pad;
    axis.high = high + pad;
  }
  const axisMap = new Map(axes.map(axis => [axis.key, axis]));
  const y = (value, key) => {
    const { low, high } = axisMap.get(key);
    const amount = (value - low) / (high - low || 1);
    return top + (key === "yield" ? amount : 1 - amount) * (bottom - top);
  };
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", tabindex: 0,
    "aria-label": "聚合久期、反向10年国债收益率及10Y减1Y期限利差。左右方向键查看日期",
    "data-range-start": from, "data-range-end": to, "data-yield-axis": "reversed" });
  for (const axis of axes) svg.append(svgNode("text", { x: axis.labelX, y: 12, "text-anchor": axis.labelAlign, fill: axis.color }, axis.label));
  for (let i = 0; i <= 4; i++) {
    const fraction = i / 4, level = top + fraction * (bottom - top);
    svg.append(svgNode("line", { x1: left, x2: right, y1: level, y2: level, class: "grid" }));
    for (const axis of axes) {
      const amount = axis.key === "yield" ? fraction : 1 - fraction;
      const value = axis.low + (axis.high - axis.low) * amount;
      svg.append(svgNode("text", { x: axis.textX, y: level + 4, "text-anchor": axis.align,
        fill: axis.key === "duration" ? "#81786b" : axis.color }, number(value, axis.digits)));
    }
  }
  for (const line of rows) {
    let previous = null;
    const points = line.points.map(p => {
      const time = Date.parse(p.date);
      const command = previous == null || time - previous > 12 * 86400000 ? "M" : "L";
      previous = time;
      return `${command}${x(time).toFixed(2)},${y(p.value, line.axis).toFixed(2)}`;
    }).join(" ");
    const attrs = { d: points, fill: "none", stroke: line.color, "stroke-width": line.axis === "duration" ? 2.3 : 1.8 };
    if (line.dash) attrs["stroke-dasharray"] = line.dash;
    svg.append(svgNode("path", attrs));
  }
  const ticks = width < 600 ? 2 : 4;
  for (let i = 0; i <= ticks; i++) {
    const t = first + (last - first) * i / ticks;
    svg.append(svgNode("text", { x: x(t), y: height - 7, "text-anchor": i === 0 ? "start" : i === ticks ? "end" : "middle" }, new Date(t).toISOString().slice(0, 10)));
  }
  const cursor = svgNode("line", { x1: left, x2: left, y1: top, y2: bottom, stroke: "#8a99a8", "stroke-dasharray": "3 3" });
  svg.append(cursor);
  return { svg, cursor, x, timeAt: pixel => first + (pixel - left) / (right - left) * (last - first) };
}

function historicalDuration(ui, research) {
  const panel = ui.panel("走势对照：聚合久期、10Y 国债与10Y−1Y期限利差");
  panel.classList.add("pure-history-panel");
  const clean = rows => rows.filter(p => p.date && p.date <= research.asOf && Number.isFinite(p.value)).sort((a, b) => a.date.localeCompare(b.date));
  const yields = research.yieldCurve?.points || [];
  const yieldPoints = key => clean(yields.map(p => ({ date: p.date, value: p[key] })));
  const series = [
    { name: "聚合估计久期中位数", axis: "duration", color: "#9c7642", unit: "年", points: clean((research.history || []).map(p => ({ ...p, value: p.median ?? p.value }))) },
    { name: "10Y国债收益率（反向）", axis: "yield", color: "#b35342", unit: "%", points: yieldPoints("tenYear") },
    { name: "10Y−1Y期限利差", axis: "spread", color: "#527fa1", unit: "bp", dash: "7 3 2 3", points: yieldPoints("spreadBp") },
    { name: "10Y−2Y期限利差", axis: "spread", color: "#8a6dad", unit: "bp", dash: "6 4", points: yieldPoints("spread2Bp") },
  ];
  const model = series[0].points;
  const dates = model.length ? [...new Set(series.flatMap(line => line.points.filter(p => p.date >= model[0].date).map(p => p.date)))].sort() : [];
  if (dates.length < 2) {
    panel.append(ui.node("p", "pure-caption", "暂无有效日频久期。"));
    return panel;
  }
  const last = dates.length - 1;
  const maps = series.map(line => new Map(line.points.map(p => [p.date, p])));
  const heading = ui.node("div", "pure-history-heading");
  const range = selector(ui, null, "市场走势区间", [["all", "可得历史"], ["custom", "自选区间"], ["12", "近1年"], ["6", "近6月"], ["3", "近3月"]], "all").element;
  heading.append(panel.querySelector("h3"), range);
  const toggles = ui.node("div", "pure-history-toggles");
  toggles.setAttribute("aria-label", "走势曲线开关");
  const chart = ui.node("div", "pure-history-plot");
  const readout = ui.node("div", "pure-history-readout");
  readout.setAttribute("role", "status");
  readout.setAttribute("aria-live", "off");
  const navigator = ui.node("div", "pure-history-nav");
  const overview = ui.node("div", "pure-history-overview");
  overview.setAttribute("aria-hidden", "true");
  const sliderRow = ui.node("div", "pure-history-sliders");
  const startSlider = ui.node("input"), endSlider = ui.node("input");
  for (const [element, name] of [[startSlider, "拖动起始日期"], [endSlider, "拖动结束日期"]]) {
    Object.assign(element, { type: "range", min: "0", max: String(last) });
    element.setAttribute("aria-label", name);
  }
  sliderRow.append(startSlider, endSlider);
  navigator.append(overview, sliderRow);
  const dateFields = ui.node("div", "pure-history-dates");
  const startDate = ui.node("input"), endDate = ui.node("input");
  for (const [element, label] of [[startDate, "开始"], [endDate, "结束"]]) {
    const field = ui.node("label", null, label);
    Object.assign(element, { type: "date", min: dates[0], max: dates[last] });
    field.append(element);
    if (label === "结束") dateFields.append(ui.node("span", null, "—"));
    dateFields.append(field);
  }
  const reset = chip(ui, "重置区间");
  dateFields.append(reset);
  const coverage = ui.node("p", "pure-history-coverage",
    `日频久期：${model[0].date}—${model.at(-1).date}。国债：${series[1].points[0]?.date ?? missing}—${series[1].points.at(-1)?.date ?? missing}。聚合使用当日有效基金，每个产品一票。`);
  const spreadCoverage = ui.node("span", null,
    ` 10Y−2Y：${series[3].points[0]?.date ?? missing}—${series[3].points.at(-1)?.date ?? missing}。`);
  coverage.append(spreadCoverage);
  panel.append(heading, toggles, chart, readout, navigator, dateFields, coverage);

  const times = dates.map(date => Date.parse(date));
  const min = Math.min(...model.map(p => p.value)), max = Math.max(...model.map(p => p.value));
  const spark = svgNode("svg", { viewBox: "0 0 900 42", preserveAspectRatio: "none" });
  const path = model.map((p, i) => `${i ? "L" : "M"}${((Date.parse(p.date) - times[0]) / (times[last] - times[0]) * 900).toFixed(2)},${(38 - (p.value - min) / (max - min || 1) * 34).toFixed(2)}`).join(" ");
  spark.append(svgNode("path", { d: path, fill: "none", stroke: "#b9a17c", "stroke-width": 1 }));
  overview.append(spark);

  let left = 0, right = last, position = last;
  const visible = new Set([0, 1, 2]);
  function paint() {
    startDate.value = dates[left];
    endDate.value = dates[right];
    startSlider.value = left;
    endSlider.value = right;
    spreadCoverage.hidden = !visible.has(3);
    sliderRow.style.setProperty("--history-left", `${left / last * 100}%`);
    sliderRow.style.setProperty("--history-right", `${(1 - right / last) * 100}%`);
    const options = series.filter((_, i) => visible.has(i));
    const geometry = durationHistoryGraphic(options, dates[left], dates[right], Math.max(340, Math.min(1400, Math.round(chart.clientWidth || 900))));
    const { svg, cursor, x, timeAt } = geometry;
    function show(index) {
      position = Math.max(left, Math.min(right, index));
      const day = dates[position], pixel = x(times[position]);
      cursor.setAttribute("x1", pixel); cursor.setAttribute("x2", pixel);
      readout.replaceChildren(ui.node("b", null, day));
      series.forEach((line, i) => {
        if (!visible.has(i)) return;
        const point = maps[i].get(day);
        const entry = ui.node("span");
        const mark = ui.node("i");
        mark.style.background = line.color;
        entry.append(mark, `${line.name}：`, ui.node("strong", null,
          point ? `${number(point.value, line.axis === "spread" ? 1 : 2)}${line.unit}` : "当日无值"));
        if (line.axis === "duration" && Number.isFinite(point?.n)) entry.append(` · ${qty(point.n)}只`);
        readout.append(entry);
      });
    }
    svg.addEventListener("pointermove", event => {
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const t = timeAt(point.x);
      let low = left, high = right;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (times[middle] < t) low = middle + 1; else high = middle;
      }
      if (low > left && Math.abs(times[low - 1] - t) < Math.abs(times[low] - t)) low--;
      show(low);
    });
    svg.addEventListener("keydown", event => {
      const index = { Home: left, End: right, ArrowLeft: position - 1, ArrowRight: position + 1 }[event.key];
      if (index === undefined) return;
      event.preventDefault(); show(index);
    });
    chart.replaceChildren(svg);
    show(position);
  }
  series.forEach((line, i) => {
    const button = chip(ui, line.name);
    const mark = ui.node("i");
    mark.style.borderTop = `2px ${line.dash ? "dashed" : "solid"} ${line.color}`;
    button.prepend(mark);
    button.setAttribute("aria-pressed", String(visible.has(i)));
    button.addEventListener("click", () => {
      if (visible.has(i)) visible.delete(i); else visible.add(i);
      button.setAttribute("aria-pressed", String(visible.has(i))); paint();
    });
    toggles.append(button);
  });
  startSlider.addEventListener("input", () => { left = Math.min(right - 1, startSlider.valueAsNumber); range.value = "custom"; paint(); });
  endSlider.addEventListener("input", () => { right = Math.max(left + 1, endSlider.valueAsNumber); range.value = "custom"; paint(); });
  startDate.addEventListener("change", () => {
    if (!startDate.value) return;
    left = Math.min(right - 1, Math.max(0, dates.findIndex(d => d >= startDate.value)));
    range.value = "custom"; paint();
  });
  endDate.addEventListener("change", () => {
    if (!endDate.value) return;
    right = Math.max(left + 1, dates.findLastIndex(d => d <= endDate.value));
    range.value = "custom"; paint();
  });
  function selectRange() {
    if (range.value === "custom") return;
    left = 0;
    if (range.value !== "all") {
      const boundary = new Date(times[last]);
      const day = boundary.getUTCDate();
      boundary.setUTCDate(1);
      boundary.setUTCMonth(boundary.getUTCMonth() - Number(range.value));
      const monthEnd = new Date(Date.UTC(boundary.getUTCFullYear(), boundary.getUTCMonth() + 1, 0)).getUTCDate();
      boundary.setUTCDate(Math.min(day, monthEnd));
      left = Math.max(0, dates.findIndex(date => date >= boundary.toISOString().slice(0, 10)));
    }
    right = last;
    position = right;
    paint();
  }
  range.addEventListener("change", selectRange);
  reset.addEventListener("click", () => { range.value = "all"; selectRange(); });
  paint();
  if (typeof ResizeObserver === "function") {
    let width = chart.clientWidth;
    const observer = new ResizeObserver(() => {
      if (!chart.isConnected) { observer.disconnect(); return; }
      if (chart.clientWidth > 0 && Math.abs(chart.clientWidth - width) > 5) { width = chart.clientWidth; paint(); }
    });
    observer.observe(chart);
  }
  return panel;
}

function durationResearch(ui, group, fundLink) {
  const pane = disclosure(ui, "更多行情、研究指标与自定义区间", "specialist");
  pane.classList.add("pure-specialist");
  const research = group.durationResearch;
  if (!research) {
    pane.append(ui.node("p", "pure-caption", "当前版本没有绑定纯债久期专题数据。"));
    return pane;
  }
  const {assets, coverage, yieldCurve} = research;
  const rate = yieldCurve?.points?.findLast(point => point.date === yieldCurve.asOf);
  const asOf = ui.node("p", "pure-source-dates",
    `净值 ${research.navAsOf || group.asOf || missing} · 国债曲线 ${yieldCurve?.asOf || missing} · 聚合久期 ${research.asOf || missing} · 规模披露 ${assets?.asOf || missing}${research.generatedAt ? ` · 生成时间 ${research.generatedAt}` : ""}`);
  const intro = ui.node("p", "pure-specialist-intro", "先看纯债基金对利率变化的敏感程度，再看国债利率与长短端利差，最后比较不同涨幅基金的久期。");
  const facts = ui.node("div", "pure-specialist-facts");
  facts.append(fact(ui, "纯债估计久期中位数", number(research.median, 3), "年", research.asOf),
    fact(ui, "10年期国债收益率", number(rate?.tenYear, 4), "%", yieldCurve?.asOf),
    fact(ui, "10年−1年期限利差", number(rate?.spreadBp), "bp", yieldCurve?.asOf));
  const scope = disclosure(ui, "基金覆盖与规模范围");
  const coverageFacts = ui.node("div", "pure-coverage-facts");
  coverageFacts.append(fact(ui, "纯债组合", qty(coverage?.total), "只"),
    fact(ui, `${assets?.asOf || missing} 披露规模 · ${qty(assets?.reported)}只`, Number.isFinite(assets?.assetsCny) ? number(assets.assetsCny / 1e12) : missing, "万亿元"),
    fact(ui, "日频久期可用", qty(coverage?.available), "只"),
    fact(ui, `久期至 ${research.asOf || missing}`, qty(coverage?.current), "只"));
  scope.append(coverageFacts);
  const structure = ui.panel("市场规模与分类结构");
  const groups = assets?.groups || [];
  const sum = groups.reduce((total, row) => total + (row.assetsCny || 0), 0);
  const grid = ui.node("div", "pure-asset-grid");
  for (const row of groups) {
    const item = ui.node("div");
    const bars = ui.node("div", "pure-asset-line");
    const track = ui.node("span", "pure-asset-track");
    const fill = ui.node("i");
    fill.style.width = `${sum > 0 ? 100 * (row.assetsCny || 0) / sum : 0}%`;
    track.append(fill);
    bars.append(ui.node("span", null, shortType(row.name)), track, ui.node("strong", null,
      Number.isFinite(row.assetsCny) ? `${Math.round(row.assetsCny / 1e8)}亿元` : missing));
    item.append(bars, ui.node("small", null, `${qty(row.total)}只 · 同期规模${qty(row.reported)}只`));
    grid.append(item);
  }
  structure.append(ui.node("p", "pure-caption", `${assets?.asOf || missing} · 净资产合计`), grid,
    ui.node("p", "pure-caption", `${qty(coverage?.missing)}只日频估计暂无可用结果 · ${qty(coverage?.stale)}只保留较早日期`));
  pane.append(asOf, intro, facts, ui.node("p", "pure-reading-guide",
    "久期越长，通常对利率变化越敏感。国债收益率与债券价格通常反向变动。期限利差是长、短期国债收益率之差，100bp等于1个百分点。久期中位数使用当日有结果的基金，每个产品一票。"),
    scope, structure, twoWindows(ui, research, fundLink), historicalDuration(ui, research));
  return pane;
}

export function renderPureMarket(parent, group, ui, settings) {
  const content = ui.node("div", "pure-market-content");
  parent.append(content, durationResearch(ui, group, settings.fundLink));
  function paint(active) {
    const selected = periodButtons.find(([key]) => key === active) || periodButtons[0];
    const report = group.periods?.[selected[1]];
    const time = ui.node("div", "context-period-row pure-period-row");
    const controls = ui.node("div", "context-periods");
    for (const [key, field, title] of periodButtons) {
      const button = chip(ui, title);
      button.setAttribute("aria-pressed", String(key === selected[0]));
      button.dataset.overviewPeriod = key;
      button.disabled = !group.periods?.[field];
      button.addEventListener("click", () => {
        settings.onPeriod(key); paint(key);
        content.querySelector(`[data-overview-period="${key}"]`)?.focus({preventScroll: true});
      });
      controls.append(button);
    }
    time.append(ui.node("p", "context-asof", report ? `${report.start} 至 ${report.end}` : group.asOf || ""), controls);
    content.replaceChildren(time);
    if (!report) return;
    const benchmark = report.benchmarks?.find(index => index.kind === "main") || report.series?.[1];
    const benchmarkValue = benchmark?.points?.at(-1)?.value;
    const difference = report.median - benchmarkValue;
    let caption = `中债新综合财富（总值） ${pct(benchmarkValue, 2, true)}。`;
    if (Number.isFinite(difference)) caption += Math.abs(difference * 100) < .005
      ? "同类基金收益中位数与中债新综合财富（总值）基本持平。"
      : `同类基金收益中位数比中债新综合财富（总值） ${difference > 0 ? "高" : "低"} ${number(Math.abs(difference) * 100)} 个百分点。`;
    const facts = ui.node("div", "pure-market-facts");
    const medianCard = fact(ui, "同类基金收益中位数", pct(report.median, 2, true), null,
      `有效 ${qty(report.n)} / ${qty(report.total)} 只`);
    medianCard.querySelector("strong").classList.add(colorKind(report.median) || "flat");
    const range = fact(ui, "中间六成基金的收益", pct(report.low, 2, true), null, "排除两端各 20% 后的范围");
    range.classList.add("pure-range-fact");
    range.querySelector("strong").append(ui.node("small", null, "至"), pct(report.high, 2, true));
    facts.append(medianCard, fact(ui, "正收益基金占比", pct(report.positive, 1), null,
      `${qty(report.up ?? Math.round(report.positive * report.n))} 只取得正收益`), range);
    const grid = ui.node("div", "pure-market-grid");
    grid.append(indexPanel(ui, report), subgroupPanel(ui, report, group.durationResearch?.yieldCurve));
    const methods = disclosure(ui, "数据来源、样本与计算方法", "pure-methodology");
    for (const note of group.notes || []) methods.append(ui.node("p", "pure-caption", note));
    content.append(ui.node("p", "pure-summary", caption), facts, lookup(ui, report, settings.fundLink),
      grid, ...marketDuration(ui, report, group), methods);
  }
  paint(settings.period);
}
