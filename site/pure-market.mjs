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
  const x0 = options.history ? 62 : 52, x1 = width - (options.history ? 150 : 25), y0 = 13, y1 = height - 27;
  const x = index => x0 + (x1 - x0) * index / (dates.length - 1);
  const shared = scale(usable.flatMap(line => [...line.values.values()]), !options.history);
  const bounds = usable.map(line => options.history ? scale([...line.values.values()]) : shared);
  const y = (value, i) => y1 - (value - bounds[i].start) / (bounds[i].stop - bounds[i].start) * (y1 - y0);

  const graphic = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, tabindex: 0, role: "slider",
    "aria-label": options.aria || "指数走势，逐交易日查看", "aria-valuemin": 1, "aria-valuemax": dates.length });
  const formatAxis = options.history ? usable[0].format : value => `${Number((value * 100).toFixed(2))}%`;
  for (const value of bounds[0].ticks) {
    graphic.append(svgNode("line", { x1: x0, x2: x1, y1: y(value, 0), y2: y(value, 0), class: Math.abs(value) < 1e-10 ? "zero" : "grid" }),
      svgNode("text", { x: x0 - 6, y: y(value, 0) + 4, "text-anchor": "end" }, formatAxis(value)));
  }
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
    graphic.append(svgNode("text", { x: x(i), y: height - 7, "text-anchor": "middle" }, options.history ? dates[i] : dates[i].slice(5)));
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
    let closest = Infinity, ordinate = y0;
    usable.forEach((line, i) => {
      const value = line.values.get(day);
      figures[i].textContent = line.format(value);
      figures[i].className = options.history ? "" : colorKind(value);
      dots[i].setAttribute("visibility", Number.isFinite(value) && active ? "visible" : "hidden");
      if (!Number.isFinite(value)) return;
      const yy = y(value, i);
      dots[i].setAttribute("cx", x(index)); dots[i].setAttribute("cy", yy);
      const distance = Number.isFinite(pointerY) ? Math.abs(yy - pointerY) : i;
      if (distance < closest) { closest = distance; ordinate = yy; }
    });
    horizontal.setAttribute("y1", ordinate);
    horizontal.setAttribute("y2", ordinate);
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
  const validation = (evidence?.periods || []).map(row => ({ ...row, bondN: qty(row.bondN), extendedN: qty(row.extendedN),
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
  if (rows.length < 2) return null;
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

function bars(ui, results, names, openRow) {
  const graphic = svgNode("svg", {viewBox: "0 0 1120 270", role: "img", "aria-label": `${names.join("与")}的五组估计久期对比`});
  const values = results.flatMap(result => result.groups.map(group => group.duration)).filter(Number.isFinite);
  const range = scale(values.length ? values : [0, 1], true);
  const y = v => 181 - (v - range.start) * 153 / (range.stop - range.start);
  graphic.append(svgNode("text", {x: 44, y: 15}, "久期 · 年"));
  for (const value of range.ticks) graphic.append(svgNode("line", {x1: 44, x2: 1100, y1: y(value), y2: y(value), class: "grid"}),
    svgNode("text", {x: 36, y: y(value) + 4, "text-anchor": "end"}, number(value, 1)));
  for (let i = 0; i < 5; i++) {
    const center = 44 + (i + .5) * (1100 - 44) / 5;
    results.forEach((result, j) => {
      const group = result.groups[i], value = group.duration, x = center + (j === 0 ? -40 : 4);
      const label = `${names[j]} · ${group.label} · ${qty(group.rows.length)} 只 · ${number(value, 3)} 年`;
      const button = svgNode("g", {role: "button", tabindex: 0, "aria-label": label});
      const exists = Number.isFinite(value);
      button.append(svgNode("title", {}, label),
        svgNode("rect", { x, y: exists ? Math.min(y(value), y(0)) : y(0), width: 36, rx: 3, height: exists ? Math.abs(y(value) - y(0)) : 0, class: j ? "other" : "main" }),
        svgNode("text", {x: x + 18, y: (exists ? Math.min(y(value), y(0)) : y(0)) - 7, "text-anchor": "middle", class: "bar-value"}, number(value)),
        svgNode("rect", {x, y: 20, width: 36, height: 169, fill: "transparent"}));
      button.addEventListener("click", () => openRow(j, i));
      button.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openRow(j, i); } });
      graphic.append(button);
    });
    const [a, b] = results.map(result => result.groups[i]);
    graphic.append(svgNode("text", { x: center, y: 207, "text-anchor": "middle" }, groupNames[i]),
      svgNode("text", { x: center, y: 226, "text-anchor": "middle" }, `主 ${qty(a.rows.length)} 只 ／ 对 ${qty(b.rows.length)} 只`),
      svgNode("text", { x: center, y: 246, "text-anchor": "middle" }, `${pct(a.ret, 3)} ／ ${pct(b.ret, 3)}`));
  }
  const outer = ui.node("div", "pure-duration-bars"); outer.append(graphic);
  return outer;
}

function twoWindows(ui, research, fundLink) {
  const panel = ui.panel("涨幅靠前的基金久期更长吗");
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
  const qualityTable = ui.node("div");
  quality.append(qualityTable, ui.node("p", "pure-caption", "两个窗口独立选取可比基金并排序。净值或所选久期端点缺失即排除，收益相同的基金保留在同一组。"),
    ui.node("p", "pure-caption", "自然日目标是非交易日时，使用之前最近的估计交易日。收益等于期末复权净值除以期初复权净值减一。秩相关使用同一批有效基金。"));
  const details = disclosure(ui, "基金明细");
  const tableFilters = ui.node("div", "pure-detail-options");
  const detailWindow = selector(ui, "窗口", "明细窗口", [["0", "主窗口"], ["1", "对比窗口"]], "0");
  const detailGroup = selector(ui, "分组", "明细涨幅分组", groupNames.map((label, i) => [String(i), label]), "0");
  const tableHost = ui.node("div");
  tableFilters.append(detailWindow.field, detailGroup.field); details.append(tableFilters, tableHost);
  panel.append(controls, dates, summary, legend, chart,
    ui.node("p", "pure-caption", "每组依次列出主／对窗口只数与收益中位数。点柱形可看该组基金。"), quality, details);

  let results = [], windows = [], labels = [], page = 0;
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
      const link = ui.node("a", null, row.name || row.code); link.href = fundLink(row.code);
      fund.append(link, ui.node("small", null, row.code));
      return {fund, ret: pct(row.ret, 3), duration: `${number(row.duration, 3)} 年`, type: shortType(row.sector || row.bondType)};
    });
    tableHost.append(referenceTable(ui, "基金明细", [["fund", "基金"], ["ret", "区间收益"],
      ["duration", `${moment.element.value === "final" ? "期末" : "期初"}久期`], ["type", "类型"]], rows));
    const pagination = ui.node("div", "pure-detail-options");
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
        `${windows[i].start} → ${windows[i].end} · ${qty(windows[i].tradingIntervals)} 个交易日区间 · 可比 ${qty(result.n)} / ${qty(result.total)} 只` : "无可比窗口"));
      return line;
    }));
    summary.replaceChildren(...results.map((row, i) => {
      const section = ui.node("section", i ? "other" : "main");
      const leaders = ui.node("p");
      leaders.append("涨幅前列　", ui.node("strong", "pure-leader", `${number(row.groups[0].duration, 3)}年`),
        "　 涨幅末列 ", ui.node("b", null, `${number(row.groups[4].duration, 3)}年`));
      section.append(ui.node("h4", null, labels[i]), leaders, ui.node("small", null,
        `${typeLabel}久期${statLabel} · 首尾差 ${number(row.difference, 3)}年 · 秩相关 ${number(row.rho, 3)}`));
      return section;
    }));
    legend.replaceChildren(...results.map((result, i) =>
      ui.node("span", i ? "other" : "main", `${labels[i]} · ${qty(result.n)}只`)));
    chart.replaceChildren(bars(ui, results, labels, openRow));
    qualityTable.replaceChildren(referenceTable(ui, "样本与计算口径",
      [["window", "窗口"], ["total", "候选"], ["noStart", "缺期初净值"], ["noEnd", "缺期末净值"], ["returnN", "收益可比"],
        ["noDuration", "缺所选久期"], ["valid", "有效"]],
      results.map((row, i) => ({window: labels[i], total: qty(row.total), noStart: qty(row.missStart), noEnd: qty(row.missEnd),
        returnN: qty(row.returnN), noDuration: qty(row.missDuration), valid: qty(row.n)}))));
    page = 0; detailRows();
  }
  controls.addEventListener("change", update);
  tableFilters.addEventListener("change", () => { page = 0; detailRows(); });
  details.addEventListener("toggle", detailRows);
  update();
  return panel;
}

function historicalDuration(ui, research) {
  const panel = ui.panel("走势对照：聚合久期、10Y 国债与10Y−1Y期限利差");
  const series = [
    {name: "聚合估计久期中位数", color: "#4a7778", format: n => `${number(n, 2)} 年`,
      points: (research.history || []).map(p => ({date: p.date, value: p.median ?? p.value}))},
    {name: "10Y国债收益率（反向）", color: "#9b6455", format: n => `${number(-n, 3)}%`,
      points: (research.yieldCurve?.points || []).map(p => ({date: p.date, value: Number.isFinite(p.tenYear) ? -p.tenYear : null}))},
    {name: "10Y−1Y期限利差", color: "#ae904f", format: n => `${number(n)} bp`,
      points: (research.yieldCurve?.points || []).map(p => ({date: p.date, value: p.spreadBp}))},
    {name: "10Y−2Y期限利差", color: "#746889", format: n => `${number(n)} bp`,
      points: (research.yieldCurve?.points || []).map(p => ({date: p.date, value: p.spread2Bp}))},
  ];
  const dates = [...new Set(series.flatMap(line => line.points.filter(p => p.date && Number.isFinite(p.value)).map(p => p.date)))].sort();
  if (dates.length < 2) {
    panel.append(ui.node("p", "pure-caption", "暂无可核验的历史序列。"));
    return panel;
  }
  const top = ui.node("div", "pure-history-controls");
  const dateLabels = ui.node("div", "pure-detail-options");
  const periods = ui.node("div", "pure-history-buttons");
  const toggles = ui.node("div", "pure-history-toggles");
  const graphic = ui.node("div");
  const dragTrack = ui.node("div", "pure-history-sliders");
  const enabled = new Set([0, 1, 2]);
  const left = ui.node("input"), right = ui.node("input");
  const sliderLeft = ui.node("input"), sliderRight = ui.node("input");
  for (const [element, aria] of [[left, "走势区间起点"], [right, "走势区间终点"]]) {
    element.type = "date"; element.min = dates[0]; element.max = dates.at(-1);
    element.setAttribute("aria-label", aria);
  }
  for (const [element, name] of [[sliderLeft, "拖动走势区间起点"], [sliderRight, "拖动走势区间终点"]]) {
    element.type = "range"; element.min = "0"; element.max = dates.length - 1; element.setAttribute("aria-label", name);
  }
  const reset = chip(ui, "重置区间");
  dateLabels.append("观察区间", left, " 至 ", right, reset);
  dragTrack.append(sliderLeft, sliderRight);
  top.append(periods, dateLabels, toggles);
  panel.append(ui.node("p", "pure-caption", "国债收益率轴反向显示。点击图例可切换序列，拖动下方手柄可以缩放观察区间。"),
    top, graphic, dragTrack);
  let a = 0, b = dates.length - 1;
  function paint() {
    left.value = dates[a]; right.value = dates[b];
    sliderLeft.value = a; sliderRight.value = b;
    graphic.replaceChildren(linesChart(ui, series.filter((_, i) => enabled.has(i)).map(line => ({
      ...line, points: line.points.filter(point => point.date >= dates[a] && point.date <= dates[b]),
    })), {history: true, aria: "聚合久期、反向10年国债收益率及期限利差，左右方向键查看日期"}));
  }
  function selectRange(months) {
    const end = new Date(`${dates.at(-1)}T00:00:00Z`);
    const day = end.getUTCDate();
    end.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() - months);
    const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
    end.setUTCDate(Math.min(day, last));
    const anchor = end.toISOString().slice(0, 10);
    a = months ? Math.max(0, dates.findIndex(date => date >= anchor)) : 0;
    b = dates.length - 1;
    paint();
  }
  for (const [months, label] of [[0, "可得历史"], [12, "1年"], [6, "6月"], [3, "3月"]]) {
    const button = chip(ui, label);
    button.addEventListener("click", () => selectRange(months));
    periods.append(button);
  }
  series.forEach((line, i) => {
    const toggle = chip(ui, line.name);
    toggle.style.setProperty("--index-color", line.color);
    toggle.disabled = line.points.filter(point => Number.isFinite(point.value)).length < 2;
    toggle.setAttribute("aria-pressed", String(enabled.has(i) && !toggle.disabled));
    toggle.addEventListener("click", () => {
      if (enabled.has(i)) enabled.delete(i); else enabled.add(i);
      toggle.setAttribute("aria-pressed", String(enabled.has(i))); paint();
    });
    toggles.append(toggle);
  });
  reset.addEventListener("click", () => selectRange(0));
  left.addEventListener("change", () => { const index = dates.findIndex(d => d >= left.value); a = Math.min(b - 1, Math.max(0, index)); paint(); });
  right.addEventListener("change", () => { const index = dates.findLastIndex(d => d <= right.value); b = Math.max(a + 1, index); paint(); });
  sliderLeft.addEventListener("input", () => { a = Math.min(b - 1, Number(sliderLeft.value)); paint(); });
  sliderRight.addEventListener("input", () => { b = Math.max(a + 1, Number(sliderRight.value)); paint(); });
  selectRange(0);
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
  scope.append(ui.node("p", "pure-caption", `模型范围 ${qty(coverage?.total)} 只 · 同日有效 ${qty(coverage?.current)} 只 · 较早日期 ${qty(coverage?.stale)} 只 · 暂无估计 ${qty(coverage?.missing)} 只。`),
    ui.node("p", "pure-caption", `${research.model || ""}。每产品使用一个代表份额。各子类净资产按同一报告期汇总。`));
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
