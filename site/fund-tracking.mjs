const SVG = "http://www.w3.org/2000/svg";
const dayMillis = 86400000;
const colors = ["#0b7774", "#c5913d"];
const indexColors = {
  "000300.SH": "#1565c0", "000905.SH": "#ef6c00", "000906.SH": "#6a1b9a",
  "399370.SZ": "#00897b", "399371.SZ": "#5d4037",
};
const percent = value => Number.isFinite(value) ? `${(100 * value).toFixed(1)}%` : "—";
const percent2 = value => Number.isFinite(value) ? value === 0 ? "0%" : `${(100 * value).toFixed(2)}%` : "—";
const fixed = (value, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const count = value => Number.isInteger(value) ? `${value}只` : "—";
const dateKey = value => Date.parse(`${value}T00:00:00Z`);

function element(tag, content, className) {
  const result = document.createElement(tag);
  if (content != null) result.textContent = content;
  if (className) result.className = className;
  return result;
}

function svgNode(tag, attrs, content) {
  const result = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) result.setAttribute(key, value);
  if (content != null) result.textContent = content;
  return result;
}

function note(content) {
  return element("p", content, "fund-disclosure-note");
}

function card(title, hint) {
  const section = element("article", null, "panel fund-study-card fund-tracking-card");
  const heading = element("header", null, "fund-tracking-heading");
  heading.append(element("h3", title));
  if (hint) heading.append(element("span", hint));
  section.append(heading);
  return section;
}

function table(headers, rows, caption) {
  const wrap = element("div", null, "fund-performance-table fund-tracking-table");
  wrap.tabIndex = 0;
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", caption);
  const grid = element("table", null, "research-table");
  const heading = grid.createTHead().insertRow();
  for (const label of headers) {
    const th = element("th", label);
    th.scope = "col";
    heading.append(th);
  }
  const body = grid.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) {
      const cell = tr.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value;
    }
  }
  wrap.append(grid);
  return wrap;
}

function preview(headers, rows, caption) {
  if (rows.length <= 8) return table(headers, rows, caption);
  const wrap = element("div");
  const more = element("details", null, "fund-study-fold fund-tracking-table-more");
  const summary = element("summary", `已显示 8 / ${rows.length} 行 · 展开其余 ${rows.length - 8} 行`);
  more.append(summary, table(headers, rows.slice(8), `${caption}其余披露期`));
  more.addEventListener("toggle", () => {
    summary.textContent = more.open
      ? `已显示全部 ${rows.length} 行 · 收起为 8 行`
      : `已显示 8 / ${rows.length} 行 · 展开其余 ${rows.length - 8} 行`;
  });
  wrap.append(table(headers, rows.slice(0, 8), caption), more);
  return wrap;
}

function chartAxis(data, normalized) {
  const minimum = Math.min(...data);
  const maximum = Math.max(...data);
  const center = (minimum + maximum) / 2;
  const span = maximum > minimum ? Math.max(maximum - minimum, Math.abs(center) * 1e-8, 1e-10) :
    Math.max(Math.abs(center) * .002, .0001);
  const low = normalized ? center - span * .6 : Math.min(0, minimum);
  const high = normalized ? center + span * .6 : maximum === 0 && minimum === 0 ? 1 : Math.max(0, maximum);
  const rough = (high - low || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const multiple = [1, 2, 2.5, 5, 10].find(value => value * power >= rough);
  const step = multiple * power;
  const min = normalized ? low : Math.floor(low / step) * step;
  const max = normalized ? high : Math.ceil(high / step) * step;
  const ticks = [];
  for (let i = Math.ceil(min / step); i * step <= max + step * 1e-9; i++) {
    ticks.push(Number((i * step).toPrecision(12)));
  }
  return { min, max, ticks, digits: Math.min(12, Math.max(2, -Math.floor(Math.log10(step)) + (multiple === 2.5 ? 1 : 0))) };
}

function navDateLabel(date, span) {
  if (span > 1000) return date.slice(0, 7);
  if (span > 160) return `${date.slice(0, 7)} · Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
  return date.slice(5);
}

function plot(points, lines, title, format, daily = false) {
  const values = points.flatMap(point => lines.map(line => point[line.key])).filter(Number.isFinite);
  if (!values.length) return note("暂无可核对数据。");
  const { left, right, top, bottom } = daily
    ? { left: 58, right: 896, top: 26, bottom: 298 }
    : { left: 54, right: 876, top: 24, bottom: 208 };
  const w = right + 24;
  const h = bottom + 42;
  const axis = chartAxis(values, daily);
  const x = i => points.length === 1 ? (left + right) / 2 : left + (right - left) * i / (points.length - 1);
  const y = value => bottom - (bottom - top) * (value - axis.min) / (axis.max - axis.min);

  const figure = element("figure", null, "fund-tracking-figure");
  const legend = element("div", null, "fund-tracking-legend");
  lines.forEach((line, i) => {
    const label = element("span", line.label);
    label.style.setProperty("--tracking-color", line.color || colors[i]);
    legend.append(label);
  });
  const svg = svgNode("svg", { viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": title });
  svg.classList.add("fund-tracking-chart");
  if (daily) svg.classList.add("fund-tracking-daily");
  for (const value of axis.ticks) {
    svg.append(
      svgNode("line", { x1: left, x2: right, y1: y(value), y2: y(value), class: "fund-tracking-gridline" }),
      svgNode("text", { x: left - 9, y: y(value) + 4, "text-anchor": "end" },
        daily ? value.toFixed(axis.digits) : percent2(value)),
    );
  }
  const countTicks = Math.min(points.length, daily ? 3 : 7);
  const span = (dateKey(points.at(-1).date) - dateKey(points[0].date)) / dayMillis;
  for (let i = 0; i < countTicks; i += 1) {
    const index = countTicks === 1 ? 0 : Math.round((points.length - 1) * i / (countTicks - 1));
    svg.append(svgNode("text", {
      x: x(index), y: h - 13,
      "text-anchor": i === 0 ? "start" : i === countTicks - 1 ? "end" : "middle",
    }, daily ? navDateLabel(points[index].date, span) : points[index].date.slice(0, 7)));
  }
  lines.forEach((line, i) => {
    const color = line.color || colors[i];
    const segments = [];
    let connect = false;
    points.forEach((point, j) => {
      const value = point[line.key];
      if (!Number.isFinite(value)) {
        connect = false;
        return;
      }
      segments.push(`${connect ? "L" : "M"} ${x(j).toFixed(2)} ${y(value).toFixed(2)}`);
      if (points.length === 1) svg.append(svgNode("circle", { cx: x(j), cy: y(value), r: 2.5, fill: color }));
      connect = true;
    });
    svg.append(svgNode("path", { d: segments.join(" "), stroke: color, fill: "none", "stroke-width": line.width ?? 2.5 }));
  });
  const cursor = svgNode("line", { y1: top, y2: bottom, class: "fund-tracking-cursor", visibility: "hidden" });
  const dots = lines.map((line, i) => svgNode("circle", {
    r: 4, stroke: line.color || colors[i], "stroke-width": 2, class: "fund-tracking-dot", visibility: "hidden",
  }));
  svg.append(cursor, ...dots);
  const tip = element("div", null, "fund-tracking-tooltip");
  tip.hidden = true;
  const readout = element("output", null, "fund-tracking-readout");
  readout.setAttribute("aria-live", "polite");
  const target = element("div", null, "fund-tracking-plot");
  target.tabIndex = 0;
  target.setAttribute("aria-label", `${title}，按左右方向键查看观测日`);
  const chartFrame = element("div", null, "fund-tracking-scroll");
  chartFrame.append(svg);
  target.append(chartFrame, tip);
  let current = points.length - 1;
  function select(index, active = false) {
    current = Math.max(0, Math.min(points.length - 1, index));
    const row = points[current];
    cursor.setAttribute("x1", x(current));
    cursor.setAttribute("x2", x(current));
    const ann = row.annDate ? ` · 公告 ${row.annDate} · 可用 ${row.knownDate}` : "";
    readout.textContent = `${row.date}${ann} · ${lines.map(line => `${line.label} ${format(row[line.key])}`).join(" · ")}`;
    cursor.setAttribute("visibility", active ? "visible" : "hidden");
    lines.forEach((line, i) => {
      const value = row[line.key];
      const visible = active && Number.isFinite(value);
      dots[i].setAttribute("visibility", visible ? "visible" : "hidden");
      if (visible) {
        dots[i].setAttribute("cx", x(current));
        dots[i].setAttribute("cy", y(value));
      }
    });
    tip.hidden = !active;
    if (active) {
      tip.replaceChildren(element("strong", row.date), ...lines.map(line => element("span",
        `${line.label} ${daily ? format(row[line.key]) : percent2(row[line.key])}`)));
      const matrix = svg.getScreenCTM();
      const anchor = matrix ? new DOMPoint(x(current), top).matrixTransform(matrix).x - target.getBoundingClientRect().left : target.clientWidth / 2;
      const half = tip.offsetWidth / 2 + 4;
      tip.style.left = `${Math.min(Math.max(anchor, half), target.clientWidth - half)}px`;
    }
  }
  function pointer(event) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()).x;
    select(Math.round((position - left) / (right - left) * (points.length - 1)), true);
  }
  target.addEventListener("pointermove", pointer);
  target.addEventListener("pointerdown", pointer);
  target.addEventListener("pointerleave", () => {
    if (document.activeElement !== target) select(current);
  });
  target.addEventListener("blur", () => select(current));
  target.addEventListener("keydown", event => {
    const next = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: points.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(next, true);
  });
  select(current);
  figure.append(legend, target, readout);
  return figure;
}

function trailingYears(day, years) {
  const end = new Date(dateKey(day));
  const targetYear = end.getUTCFullYear() - years;
  const month = end.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, month, Math.min(lastDay, end.getUTCDate()))).toISOString().slice(0, 10);
}

function comparisonPanel(nav, indices, name) {
  const article = card("净值与市场/风格指数跟踪", "近5年日频有效观察 · 可切换对比指数");
  const start = dateKey(nav?.from);
  const normalized = new Map();
  nav?.offsets?.forEach((offset, i) => {
    const value = nav.values[i];
    if (Number.isFinite(start) && Number.isInteger(offset) && Number.isFinite(value) && value > 0) {
      normalized.set(new Date(start + offset * dayMillis).toISOString().slice(0, 10), value);
    }
  });
  if (!normalized.size || !indices.length) {
    article.append(note("基金与指数暂无可比日频数据。"));
    return article;
  }
  const controls = element("div", null, "fund-tracking-controls");
  const label = element("label", "对比指数");
  const choice = element("select");
  for (const index of indices) {
    const option = element("option", `${index.name} · ${index.code}`);
    option.value = index.code;
    choice.append(option);
  }
  choice.value = indices.some(index => index.code === "000906.SH") ? "000906.SH" : indices[0].code;
  label.append(choice);
  controls.append(label, element("small", "仅展示本地已有连续行情的指数。曲线共同起点归一化为1。"));
  const display = element("div");
  function draw() {
    const index = indices.find(series => series.code === choice.value);
    let series = index.points.flatMap(([date, value]) => normalized.has(date) && Number.isFinite(value) && value > 0
      ? [{ date, fund: normalized.get(date), index: value }] : []);
    if (series.length > 1) {
      const boundary = trailingYears(series.at(-1).date, 5);
      series = series.filter(point => point.date >= boundary);
    }
    if (series.length < 2) {
      display.replaceChildren(note(`${name}与${index.name}的共同观测少于两个交易日。`));
      return;
    }
    const base = series[0];
    const points = series.map(row => ({ date: row.date, fund: row.fund / base.fund, index: row.index / base.index }));
    const range = `实际共同区间 ${base.date} — ${points.at(-1).date} · ${points.length} 个共同净值日 · 首日归一为1`;
    display.replaceChildren(
      element("p", range, "fund-tracking-range"),
      plot(points, [
        { key: "fund", label: name, color: "#c9352b", width: 3.2 },
        { key: "index", label: index.name, color: indexColors[index.code], width: 2 },
      ], "基金与对比指数净值走势", fixed, true),
    );
  }
  choice.addEventListener("change", draw);
  article.append(controls, display);
  draw();
  return article;
}

function datesCell(row, range = false) {
  const shown = range ? `${row.from} → ${row.to}` : row.date;
  const label = element("span", shown);
  if (row.knownDate) label.title = `${row.annDate ? `公告 ${row.annDate} · ` : ""}数据可用 ${row.knownDate}`;
  return label;
}

function stabilityPanel(transitions) {
  const panel = card("核心持仓稳定性", "前十大名单重合与披露权重变化");
  const values = transitions.map(row => row.jaccard).filter(Number.isFinite);
  const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const last = transitions.at(-1);
  const details = element("dl", null, "fund-tracking-metrics");
  for (const [heading, value, caption] of [
    ["前十大名单重合度（历史平均）", mean, values.length ? `${values.length} 个可比区间` : ""],
    ["前十大名单重合度（最近两期）", last?.jaccard, last ? `${last.common}只共同持有` : ""],
    ["最近两期前十大权重变动幅度", last?.weightChange, last ? `${last.from} → ${last.to}` : ""],
  ]) {
    const metric = element("div");
    metric.append(element("dt", heading), element("dd", percent(value)));
    if (caption) metric.append(element("dd", caption, "fund-tracking-metric-note"));
    details.append(metric);
  }
  panel.append(details, note("披露权重变化会受股价涨跌和交易共同影响。"));
  return panel;
}

function sizePanel(style) {
  const dates = style ? `${style.date} · 历史成分快照 ${style.snapshotDate} · 可用 ${style.knownDate}` : "";
  const section = card("大小盘风格", dates);
  if (!style?.buckets?.length) {
    section.append(note("暂无可对账的持仓与历史指数成分。"));
    return section;
  }
  const graph = element("ul", null, "fund-tracking-bars");
  const positive = style.buckets.filter(row => row.weight > 0);
  const scale = Math.max(.01, ...positive.map(row => row.weight));
  for (const row of positive) {
    const entry = element("li");
    const bar = element("div", null, "fund-industry-track");
    const fill = element("span");
    fill.style.width = `${100 * row.weight / scale}%`;
    bar.append(fill);
    bar.setAttribute("aria-hidden", "true");
    entry.append(element("span", row.name), bar, element("strong", percent(row.weight)));
    graph.append(entry);
  }
  const columns = element("div", null, "fund-study-grid fund-tracking-size-grid");
  columns.append(graph, table(["归属", "持股数", "占基金净值"],
    style.buckets.map(row => [row.name, count(row.count), percent(row.weight)]), "历史指数成分归属"));
  const availability = style.complete
    ? `逐股权重合计 ${percent(style.detailWeight)} · 报告股票仓位 ${percent(style.stockWeight)}`
    : `逐股权重覆盖 ${percent(style.detailWeight)} · 报告股票仓位 ${percent(style.stockWeight)} · 缺少明细权重 ${percent(style.missingWeight)}`;
  section.append(columns, note(availability), note("沪深300、中证500和中证1000分别代表大盘、中盘和小盘。港股、其他A股和未匹配持仓单列。"));
  return section;
}

function stylePanel(styles) {
  const panel = card("成长价值风格", "基金月度收益与成长/价值指数相关性");
  if (!styles.length) {
    panel.append(note("风格指数共同样本不足。"));
    return panel;
  }
  const rows = styles.map(item => [item.name, ...[1, 3, 5].map(year => {
    const entry = item.windows?.[year];
    const cell = element("span", fixed(entry?.value));
    if (entry?.start) cell.title = `${entry.start} 至 ${entry.asOf} · ${entry.n} 个共同月收益`;
    return cell;
  })]);
  const endpoints = [...new Set(styles.flatMap(item => Object.values(item.windows ?? {}).map(entry => entry.asOf).filter(Boolean)))];
  panel.append(table(["风格指数", "近1年", "近3年", "近5年"], rows, "成长价值相关性"));
  if (endpoints.length) panel.append(note(`共同样本截止 ${endpoints.join("、")}。悬停数值查看样本区间。`));
  return panel;
}

function nameCodes(codes, names) {
  if (!codes?.length) return "—";
  return codes.map(code => names[code] ? `${names[code]} ${code}` : code).join("、");
}

export function trackingPanel(data, { name = "本基金", indices = [] } = {}) {
  const panel = element("section", null, "fund-tracking-panel");
  panel.setAttribute("aria-label", "调仓跟踪");
  const intro = element("div", null, "fund-section-intro");
  intro.append(
    element("h2", "调仓跟踪"),
    element("p", "用资产仓位和季度前十大名单变化观察组合调整。报告期持仓按公告可用时间入库。"),
  );
  panel.append(intro);
  const { nav, assets = [], quarters = [], transitions = [], sizeStyles = [], styleCorrelation = [], securityNames = {} } = data ?? {};
  panel.append(comparisonPanel(nav, indices, name));
  const assetChart = card("股票与现金仓位监控", "报告期披露");
  assetChart.append(plot(assets, [{ key: "stock", label: "股票仓位", width: 3 }, { key: "cash", label: "现金仓位" }], "股票与现金仓位变化", percent));
  panel.append(assetChart);
  const row = element("div", null, "fund-study-grid");
  const concentration = card("季度前十大集中度", "占基金净值");
  concentration.append(plot(quarters, [{ key: "weight", label: "前十大集中度", width: 3 }], "季度前十大集中度变化", percent));
  row.append(concentration, stabilityPanel(transitions));
  panel.append(row, stylePanel(styleCorrelation), sizePanel(sizeStyles[0]));
  const lookup = new Map(transitions.map(record => [record.to, record]));
  const history = card("季度前十大名单变化", "近二十个披露期 · 各期与上一可得季报比较");
  const historyRows = [...quarters].reverse().map(quarter => [
    datesCell(quarter), count(quarter.count), percent(quarter.weight),
    nameCodes(lookup.get(quarter.date)?.entered, securityNames),
    nameCodes(lookup.get(quarter.date)?.exited, securityNames),
  ]);
  history.append(historyRows.length ? preview(["报告期", "披露数", "合计权重", "新进前十", "退出前十"], historyRows, "季度前十大名单变化") : note("暂无可比持仓历史。"));
  const trajectory = card("逐期调仓轨迹 · 全部名单与权重变化", "按季度前十大披露口径比较");
  const transitionRows = [...transitions].reverse().map(transition => [
    datesCell(transition, true), percent(transition.jaccard), count(transition.common),
    nameCodes(transition.entered, securityNames), nameCodes(transition.exited, securityNames), percent(transition.weightChange),
  ]);
  trajectory.append(transitionRows.length ? preview(
    ["区间", "两期股票名单重合度", "共同持有", "新出现名称 / 代码", "未列前十名称 / 代码", "披露权重变化"],
    transitionRows, "逐期调仓轨迹",
  ) : note("暂无两期可比的季度披露。"));
  trajectory.append(note("名单变化描述股票进入或离开披露前十。披露权重变化为两期前十大权重差绝对值之和的一半。名称使用本地证券档案简称。"));
  panel.append(history, trajectory);
  return panel;
}
