const scopes = {
  top10: "季度前十大", quarterlyDisclosed: "季度前十大及额外列示",
  full: "完整股票持仓", halfAnnualRows: "半年报 / 年报已取得明细",
  top5: "前五大债券披露", disclosed: "前五大及其他已披露券",
};
const dimensions = [["sector", "板块"], ["level1", "中信一级"], ["level2", "中信二级"], ["level3", "中信三级"]];
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const missing = "—";

function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value != null) node.textContent = value;
  return node;
}

function formatted(value, formatter = number) {
  return Number.isFinite(value) ? formatter.format(value) : missing;
}

function fold(label, checked = false) {
  const node = el("details", "fund-study-fold");
  node.open = checked;
  node.append(el("summary", "", label));
  return node;
}

function control(label, input) {
  const wrapper = el("label", "field");
  wrapper.append(el("span", "", label), input);
  return wrapper;
}

function setOptions(input, values, selected) {
  input.replaceChildren(...values.map(([value, caption]) => {
    const item = el("option", "", caption);
    item.value = value;
    return item;
  }));
  if (values.some(([value]) => value === selected)) input.value = selected;
}

function statisticList(entries) {
  const list = el("dl", "fund-meta fund-study-time");
  for (const [title, value] of entries) {
    const field = el("div");
    field.append(el("dt", "", title), el("dd", "", value));
    list.append(field);
  }
  return list;
}

function createTable(captions, className = "") {
  const frame = el("div", "table-scroll");
  frame.tabIndex = 0;
  frame.setAttribute("role", "region");
  frame.setAttribute("aria-label", "持仓明细表，可横向滚动");
  const table = el("table", ["research-table", "fund-holdings-table", className].filter(Boolean).join(" "));
  const head = el("thead");
  const row = el("tr");
  for (const caption of captions) {
    const heading = el("th");
    heading.scope = "col";
    heading.append(caption);
    row.append(heading);
  }
  head.append(row);
  const body = el("tbody");
  table.append(head, body);
  frame.append(table);
  return { frame, body };
}

function reportCard(title) {
  const card = el("article", "panel fund-study-card fund-study-wide fund-disclosed-card");
  card.append(el("h3", "", title));
  return card;
}

function reportPicker(label, choices) {
  const select = el("select");
  setOptions(select, choices.length ? choices : [["", "暂无可得日期"]]);
  select.disabled = !choices.length;
  return [control(label, select), select];
}

function reportOptions(reports) {
  return reports.map(report => [report.reportDate, report.reportDate]);
}

function renderRows(labels, rows, className = "") {
  const { frame, body } = createTable(labels, className);
  for (const row of rows) tableRow(body, row);
  if (!rows.length) {
    const message = el("td", "", "该期暂无可得明细。");
    message.colSpan = labels.length;
    const row = el("tr");
    row.append(message);
    body.append(row);
  }
  if (className === "fund-bond-position-table") frame.classList.add("fund-bond-position-scroll");
  return frame;
}

function tableRow(body, values) {
  const row = el("tr");
  for (const item of values) {
    const cell = el("td");
    cell.append(item ?? missing);
    row.append(cell);
  }
  body.append(row);
}

function securityName(row) {
  const label = el("span");
  if (row.name && row.name !== row.code) label.append(el("strong", "", row.name), el("br"));
  label.append(row.code);
  return label;
}

function termsCell(row) {
  if (!row.isConvertible) return missing;
  const distinctName = row.underlyingName && row.underlyingName !== row.underlyingCode;
  const underlying = [distinctName ? row.underlyingName : null, row.underlyingCode].filter(Boolean).join(" ") || missing;
  const entries = [
    ["正股", underlying],
    ["转股起始日", row.startConversionDate],
    ["票面利率", row.couponTerms],
    ["赎回条款", Number.isFinite(row.redemptionTrigger)
      ? [row.redemptionLookback, row.redemptionCount, row.redemptionTrigger].join(" / ") + "%" : null],
    ["回售条款", Number.isFinite(row.putTrigger)
      ? [row.putLookback, row.putCount, row.putTrigger].join(" / ") + "%" : null],
  ].filter(([, value]) => value != null);
  if (entries.length <= 1 && underlying === missing) return missing;
  const detail = fold(underlying === missing ? "查看发行条款" : underlying);
  for (const [name, value] of entries) detail.append(el("p", "", name + " · " + value));
  return detail;
}

function compareRows(current, prior) {
  const earlier = new Map(prior.rows.map(row => [row.code, row]));
  const later = new Map(current.rows.map(row => [row.code, row]));
  const joined = [...new Set([...later.keys(), ...earlier.keys()])].map(code => {
    const next = later.get(code);
    const last = earlier.get(code);
    return {
      row: next || last, next, last,
      delta: Number.isFinite(next?.weight) && Number.isFinite(last?.weight) ? next.weight - last.weight : null,
    };
  });
  return joined.sort((a, b) =>
    Math.max(b.next?.weight || 0, b.last?.weight || 0) -
    Math.max(a.next?.weight || 0, a.last?.weight || 0));
}

function comparison(report, prior) {
  const panel = fold("新进、退出与持仓变化");
  if (!prior) {
    panel.append(el("p", "muted", "当前选择暂无上一报告期可以比较。"));
    return panel;
  }
  panel.append(el("p", "muted", prior.reportDate + " → " + report.reportDate +
    " · 新列示与不再列示表示进入或离开本期披露名单。"));
  const changes = compareRows(report, prior);
  const { frame, body } = createTable(["证券", "上期占净值", "本期占净值", "变动（百分点）", "本期披露状态"]);
  let limit = 25;
  const more = el("button", "button", "显示更多证券");
  more.type = "button";
  function render() {
    body.replaceChildren();
    for (const { row, next, last, delta } of changes.slice(0, limit)) {
      const difference = delta == null ? missing : (delta > 0 ? "+" : "") + (delta * 100).toFixed(2);
      tableRow(body, [securityName(row), formatted(last?.weight, percent), formatted(next?.weight, percent),
        difference, next && last ? "持续列示" : next ? "本期新列示" : "本期未列示"]);
    }
    more.hidden = changes.length <= limit;
  }
  more.addEventListener("click", () => {
    limit += 25;
    render();
  });
  render();
  panel.append(frame, more);
  return panel;
}

function concentrationTrend(reports, changeReport) {
  const panel = fold("持仓集中度与披露轨迹");
  if (reports.length < 2) {
    panel.append(el("p", "muted", "当前口径只有一个已取得报告期。"));
    return panel;
  }
  const ordered = [...reports].reverse();
  const finite = ordered.flatMap(report =>
    [report.metrics.assetWeight, report.metrics.totalWeight, report.metrics.top5Weight].filter(Number.isFinite));
  const ymax = Math.max(0.1, ...finite);
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 880 245");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "披露持仓权重、前五大权重与同报告期资产仓位趋势");
  svg.style.width = "100%";
  const x = index => 88 + index * 730 / (ordered.length - 1);
  const y = weight => 182 - weight * 159 / ymax;
  function mark(tag, attributes, label) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (label) node.textContent = label;
    svg.append(node);
    return node;
  }
  for (let step = 0; step <= 4; step++) {
    const rate = ymax * step / 4;
    const lineY = y(rate);
    mark("line", { x1: 88, x2: 818, y1: lineY, y2: lineY, stroke: "#ded8cd" });
    mark("text", { x: 76, y: lineY + 4, "text-anchor": "end", fill: "#60584f", "font-size": 13 }, percent.format(rate));
  }
  for (const [metric, color, label] of [
    ["assetWeight", "#a89380", "同报告期资产仓位"], ["totalWeight", "#4d7674", "明细占净值合计"], ["top5Weight", "#a58449", "明细前五大占净值"],
  ]) {
    let last = null;
    ordered.forEach((report, index) => {
      const value = report.metrics[metric];
      if (!Number.isFinite(value)) {
        last = null;
        return;
      }
      const next = [x(index), y(value)];
      if (last) mark("line", { x1: last[0], y1: last[1], x2: next[0], y2: next[1], stroke: color, "stroke-width": 2 });
      const dot = mark("circle", { cx: next[0], cy: next[1], r: 4, fill: color });
      const tooltip = document.createElementNS(ns, "title");
      tooltip.textContent = report.reportDate + " · " + label + " " + percent.format(value);
      dot.append(tooltip);
      last = next;
    });
  }
  ordered.forEach((report, index) => {
    mark("text", { x: x(index), y: 212, "text-anchor": "middle", fill: "#60584f", "font-size": 13 }, report.reportDate);
  });
  panel.append(el("p", "muted", "■ 同报告期资产仓位　● 明细占净值合计　◆ 明细前五大占净值"), svg);
  const navigator = el("div", "fund-range-control");
  for (const report of ordered) {
    const button = el("button", "button", report.reportDate);
    button.type = "button";
    button.addEventListener("click", () => changeReport(report.reportDate));
    navigator.append(button);
  }
  panel.append(navigator);
  return panel;
}

function composition(report, dimension) {
  const panel = fold("披露持仓的权重结构");
  const groups = new Map();
  for (const row of report.rows) {
    if (!Number.isFinite(row.weight)) continue;
    const group = dimension ? row.industry?.[dimension] : row.bondType;
    const name = group || "暂无分类";
    groups.set(name, (groups.get(name) || 0) + row.weight);
  }
  if (!groups.size) {
    panel.append(el("p", "muted", "本期已取得持仓缺少可核验的权重。"));
    return panel;
  }
  const { frame, body } = createTable([dimension ? "行业" : "券种", "占基金净值", "权重"]);
  const ranked = [...groups.entries()].sort((a, b) => b[1] - a[1]);
  for (const [label, weight] of ranked) {
    const bar = el("meter");
    bar.min = 0;
    bar.max = ranked[0][1] || 1;
    bar.value = weight;
    bar.setAttribute("aria-label", label + " " + percent.format(weight));
    tableRow(body, [label, percent.format(weight), bar]);
  }
  panel.append(frame);
  return panel;
}

function disclosureHistory(reports, activeReport, dimension, navigate) {
  const panel = fold(dimension ? "重仓股权重与行业结构轨迹" : "重仓券权重轨迹");
  if (reports.length < 2) {
    panel.append(el("p", "muted", "当前口径只有一个已取得报告期。"));
    return panel;
  }
  const selector = el("select");
  if (dimension) setOptions(selector, [["positions", "按证券"], ["industry", "按行业"]], "positions");
  const view = el("div");
  if (dimension) panel.append(control("轨迹分组", selector));
  panel.append(el("p", "muted", "以当前报告期权重最高的十项为行，历次报告期为列。色深表示占基金净值权重。"), view);
  function paint() {
    const industry = selector.value === "industry";
    const periods = [...reports].reverse();
    const byPeriod = new Map(periods.map(report => {
      const values = new Map();
      for (const row of report.rows) {
        if (!Number.isFinite(row.weight)) continue;
        const key = industry ? row.industry?.[dimension] || "暂无分类" : row.code;
        const item = values.get(key) || { label: industry ? key : row.name || key, value: 0 };
        item.value += row.weight;
        values.set(key, item);
      }
      return [report.reportDate, values];
    }));
    const current = byPeriod.get(activeReport.reportDate);
    const leaders = [...current.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 10);
    if (!leaders.length) {
      view.replaceChildren(el("p", "muted", "当前报告期缺少有效权重。"));
      return;
    }
    const guide = periods.map(report => {
      const button = el("button", "button", report.reportDate);
      button.type = "button";
      button.setAttribute("aria-pressed", String(report === activeReport));
      button.addEventListener("click", () => navigate(report.reportDate));
      return button;
    });
    const { frame, body } = createTable([industry ? "行业 / 板块" : "证券", ...guide]);
    const max = Math.max(0.0001, ...leaders.flatMap(([key]) => periods.map(report =>
      byPeriod.get(report.reportDate).get(key)?.value || 0)));
    for (const [key, item] of leaders) {
      const sequence = periods.map(report => {
        const value = byPeriod.get(report.reportDate).get(key)?.value;
        const cell = el("span", "", formatted(value, percent));
        cell.style.display = "block";
        cell.style.padding = "3px 8px";
        if (Number.isFinite(value)) cell.style.backgroundColor = "rgba(77,118,116," + (.07 + .35 * value / max) + ")";
        return cell;
      });
      tableRow(body, [industry || item.label === key ? item.label : item.label + " · " + key, ...sequence]);
    }
    view.replaceChildren(frame);
  }
  selector.addEventListener("change", paint);
  paint();
  return panel;
}

function valuationSummary(report, expanded = false) {
  const panel = expanded ? reportCard("最近可得重仓股估值与盈利能力") : fold("持仓估值与盈利能力");
  const valid = key => report.rows.filter(row => Number.isFinite(row.weight) && row.weight > 0 &&
    Number.isFinite(row.style?.[key]) && (key === "roeTtm" || key === "growthTtm" || row.style[key] > 0));
  const weighted = (rows, key, transform = value => value) => {
    const sum = rows.reduce((total, row) => total + row.weight, 0);
    return sum > 0 ? rows.reduce((total, row) => total + row.weight * transform(row.style[key]), 0) / sum : null;
  };
  const pe = valid("peTtm");
  const pb = valid("pbMrq");
  const roe = valid("roeTtm");
  const growth = valid("growthTtm");
  const harmonic = weighted(pe, "peTtm", value => 1 / value);
  const ordered = pe.map(row => row.style.peTtm).sort((a, b) => a - b);
  const median = ordered.length
    ? (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2 : null;
  if (expanded) panel.append(el("p", "fund-disclosure-note", `${scopes[report.scope]} · ${report.reportDate} · ${pe.length}/${report.rows.length} 只 PE 有效`));
  const metrics = [
    ["加权 PE（TTM）", formatted(weighted(pe, "peTtm"))],
    ["调和 PE（TTM）", formatted(harmonic ? 1 / harmonic : null)],
    ["100 倍封顶 PE", formatted(weighted(pe, "peTtm", value => Math.min(value, 100)))],
    ["PE 中位数", formatted(median)],
    ["加权 PB（MRQ）", formatted(weighted(pb, "pbMrq"))],
    ["加权 ROE（TTM）", formatted(weighted(roe, "roeTtm"), percent)],
  ];
  if (!expanded) metrics.push(["加权 G（净利 TTM 同比）", formatted(weighted(growth, "growthTtm"), percent)]);
  const cards = statisticList(metrics);
  if (expanded) cards.className = "fund-holding-valuation";
  panel.append(cards, el("p", "fund-disclosure-note", "有效样本 · PE " + pe.length + " 只 · PB " + pb.length +
    " 只 · ROE " + roe.length + " 只 · G " + growth.length + " 只。加权指标使用本期有效明细占净值权重重新归一化。"));
  return panel;
}

const convertibleFields = [
  ["转股价", "conversionPrice", number],
  ["转股溢价率", "conversionPremium", percent],
  ["纯债溢价率", "bondPremium", percent],
  ["正股 PE（TTM）", "underlyingPeTtm", number],
  ["正股 PB（MRQ）", "underlyingPbMrq", number],
  ["正股近 12 个月波动率", "underlyingVolatility12m", percent],
];

const classes = [
  ["国债", "国家债券", "#102c45"], ["金融债", "金融债券", "#0a7c78"], ["企业债等", "企业债等", "#c69a4b"],
  ["地方政府债", "地方政府债", "#aa966b"], ["央票", "央行票据", "#d1d8dd"], ["同业存单", "同业存单", "#9bb7c8"],
  ["其他债券", "其他债券", "#a2adb5"], ["可转债", "可转债／可交换债", "#bc554a"],
  ["资产支持证券", "资产支持证券", "#7fa8a3"],
];
const bondCategories = [["ordinary", "一般债券"], ["convertible", "可转换债券（可交换债券）"], ["abs", "资产支持证券"]];
const absoluteDays = 86400000;
const svgNamespace = "http://www.w3.org/2000/svg";

function svgNode(tag, attributes, value) {
  const node = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (value != null) node.textContent = value;
  return node;
}

function bondData(disclosure) {
  const date = disclosure?.asOf;
  if (!date || !disclosure.bondWeights?.length) return [];
  const weights = new Map(disclosure.bondWeights.map(({ name, value }) => [name, value]));
  const report = { date, weights, assets: disclosure.assetsCny, total: disclosure.bondWeight };
  const prior = disclosure.priorAsOf;
  const changes = disclosure.change;
  if (!prior || !changes?.bondWeights?.length) return [report];
  const priorWeights = new Map(changes.bondWeights.flatMap(({ name, value }) =>
    Number.isFinite(weights.get(name)) && Number.isFinite(value) ? [[name, weights.get(name) - value]] : []));
  if (!priorWeights.size) return [report];
  const priorValue = key => Number.isFinite(disclosure[key]) && Number.isFinite(changes[key])
    ? disclosure[key] - changes[key] : null;
  return [report, { date: prior, weights: priorWeights, assets: priorValue("assetsCny"), total: priorValue("bondWeight") }];
}

function bondCompositionChart(reports, rows, basis, all) {
  const legend = el("div", "fund-disclosed-legend");
  for (const [, label, color] of rows) {
    const item = el("span", "", label);
    item.style.setProperty("--holding-color", color);
    legend.append(item);
  }
  const panel = el("div");
  panel.append(legend);
  if (!reports.length) return panel;
  const ordered = [...reports].reverse();
  const values = ordered.map(report => rows.map(([key]) => report.weights.get(key)));
  const totals = values.map(row => row.reduce((sum, value) => sum + (Number.isFinite(value) && value >= 0 ? value : 0), 0));
  const max = basis === "composition" ? 1 : Math.max(1, Math.ceil(Math.max(...totals) * 4) / 4);
  const width = 800, height = 300, x0 = 55, x1 = 780, y0 = 25, y1 = 263;
  const y = value => y1 - value / max * (y1 - y0);
  const name = (all ? "债券" : "一般债") + (basis === "composition" ? "已取得金额构成百分比" : "占净资产比例");
  const chart = svgNode("svg", { class: "fund-disclosed-stack", viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": name });
  for (const tick of new Set([0, max / 4, max / 2, max * .75, max, 1])) {
    chart.append(svgNode("line", { x1: x0, x2: x1, y1: y(tick), y2: y(tick), stroke: "var(--line)" }),
      svgNode("text", { x: x0 - 7, y: y(tick) + 4, "text-anchor": "end" }, Math.round(tick * 100) + "%"));
  }
  const band = (x1 - x0) / ordered.length;
  ordered.forEach(({ date }, index) => {
    let total = 0;
    if (!values[index].some(value => Number.isFinite(value) && value < -1e-9)) values[index].forEach((amount, row) => {
      if (!Number.isFinite(amount) || amount <= 0 || !totals[index]) return;
      const value = basis === "composition" ? amount / totals[index] : amount;
      const rect = svgNode("rect", { x: x0 + band * index, y: y(total + value), width: band, height: y(total) - y(total + value),
        fill: rows[row][2], "shape-rendering": "crispEdges" });
      rect.append(svgNode("title", {}, `${date} · ${rows[row][1]} ${formatted(value, percent)}`));
      chart.append(rect);
      total += value;
    });
    chart.append(svgNode("text", { x: x0 + band * (index + .5), y: height - 9, "text-anchor": "middle" }, date));
  });
  chart.append(svgNode("line", { x1: x0, x2: x1, y1: y(1), y2: y(1), stroke: "#9c695c", "stroke-dasharray": "4 4" }));
  panel.append(chart);
  return panel;
}

function bondStructurePanel(reports, all) {
  const card = reportCard(all ? "券种结构" : "一般债券种分布");
  card.classList.add("fund-bond-specialist");
  if (!reports.length) {
    card.append(el("p", "fund-disclosure-note", "当前版本暂无同期券种金额汇总。"));
    return card;
  }
  const rows = all ? classes : classes.slice(0, -2);
  const controls = el("div", "fund-report-switch fund-bond-switch");
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", all ? "债券券种显示口径" : "一般债券种显示口径");
  const basisLabels = [
    ["composition", all ? "券种构成（100%）" : "一般债券种构成（100%）"],
    ["nav", all ? "债券占净资产（原始比例）" : "一般债占净资产（原始比例）"],
  ];
  let basis = "composition";
  const buttons = basisLabels.map(([key, title]) => {
    const button = el("button", "button", title);
    button.type = "button";
    button.addEventListener("click", () => { basis = key; draw(); });
    controls.append(button);
    return button;
  });
  const desc = el("p", "fund-disclosure-note");
  const grid = el("div", "fund-disclosed-split");
  const chart = el("div");
  const date = el("div");
  const [periodLabel, period] = reportPicker("报告期", reports.map(report => [report.date, report.date]));
  const snapshot = el("div");
  date.append(periodLabel, snapshot);
  grid.append(chart, date);
  const raw = fold("按债券品种分类的债券投资组合");
  const rawOutput = el("div");
  raw.append(rawOutput);
  card.append(controls, desc, grid);
  if (all) card.append(raw);

  function draw() {
    const report = reports.find(report => report.date === period.value) || reports[0];
    const items = rows.map(([key, label]) => [label, report.weights.get(key)]);
    const known = items.map(([, weight]) => weight).filter(Number.isFinite);
    const covered = known.reduce((sum, weight) => sum + weight, 0);
    const invalid = known.some(weight => weight < -1e-9);
    const target = all ? report.total : Number.isFinite(report.total) && Number.isFinite(report.weights.get("可转债")) &&
      Number.isFinite(report.weights.get("资产支持证券")) ? report.total - report.weights.get("可转债") -
      report.weights.get("资产支持证券") : null;
    const amount = weight => Number.isFinite(weight) && Number.isFinite(report.assets) ? weight * report.assets / 10000 : null;
    buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(basisLabels[index][0] === basis)));
    desc.textContent = (basis === "composition"
      ? "已取得券种金额归一至 100%。缺项留空，实际覆盖另列。"
      : "已取得券种金额除以同期基金净资产，可超过 100%。") + (all ? " ABS 单列。" : " 一般债不含转债和 ABS。");
    chart.replaceChildren(bondCompositionChart(reports, rows, basis, all));
    const bands = items.map(([name, weight]) => [name, formatted(amount(weight)),
      formatted(invalid ? null : basis === "composition" ?
        covered > 0 && Number.isFinite(weight) ? weight / covered : null : weight, percent)]);
    snapshot.replaceChildren(el("strong", "", report.date),
      renderRows(["券种", "市值（万元）", basis === "composition" ? "占已取金额" : "占净资产"], bands),
      el("p", "fund-disclosure-note", `已取得 ${formatted(amount(known.length ? covered : null))} 万元 · 金额覆盖 ${formatted(
        known.length && !invalid && Number.isFinite(target) && target > 0 ? covered / target : null, percent)}`));
    if (all) rawOutput.replaceChildren(renderRows(["债券品种", "公允价值（万元）", "占基金净资产"],
      [...items, ["债券合计", report.total]].map(([name, weight]) => [name, formatted(amount(weight)), formatted(weight, percent)])));
  }
  period.addEventListener("change", draw);
  draw();
  return card;
}

function bondCategory(row) {
  const label = row.bondType || "";
  if (row.isConvertible || /可转|可交换|转债|交换债/.test(label)) return "convertible";
  if (/资产支持|资产证券化|\babs\b/i.test(label)) return "abs";
  if (/国债|政府债|金融债|金融机构债|利率债|信用债|企业债|公司债|短期融资|中期票据|央行票据|同业存单|地方债/.test(label)) return "ordinary";
  return null;
}

function bondTermsTable(report, rows) {
  const labels = ["代码", "债券名称", "券种", "报告日剩余期限", "评级", "主体类型", "发行人",
    "持有数量（原表）", "公允价值（万元）", "占基金净资产", "属性来源日期"];
  return renderRows(labels, rows.map(row => {
    const duration = row.maturityDate && report?.reportDate && !row.isPerpetual ?
      (Date.parse(row.maturityDate) - Date.parse(report.reportDate)) / absoluteDays / 365.25 : null;
    const rating = row.ratingDate && row.ratingDate <= report?.reportDate ? row.rating : null;
    const cells = [row.code, row.name, row.bondType, Number.isFinite(duration) && duration >= 0 ? formatted(duration) + "年" : missing,
      rating, row.issuerType, row.issuer, row.quantity === 0 && row.valueCny > 0 ? "待核（原值0）" : formatted(row.quantity),
      formatted(Number.isFinite(row.valueCny) ? row.valueCny / 10000 : null), formatted(row.weight, percent), row.attributesDate];
    return cells;
  }), "fund-bond-position-table");
}

function bondHoldingsPair(reports, workspace, documents) {
  const wrapper = el("div", "fund-disclosed-split fund-study-wide fund-disclosed-holding-pair");
  const top = reportCard("可得持债金额前五");
  top.classList.add("fund-bond-specialist");
  const [topLabel, topDate] = reportPicker("报告期", reportOptions(reports));
  const topBody = el("div");
  top.append(topLabel, topBody);
  const detail = reportCard("可得持债明细");
  detail.classList.add("fund-bond-specialist");
  const [kindLabel, kind] = reportPicker("类别", bondCategories);
  if (workspace === "convertible") kind.value = "convertible";
  const [dateLabel, date] = reportPicker("日期", []);
  const controls = el("div", "fund-report-switch");
  controls.append(kindLabel, dateLabel);
  const detailBody = el("div");
  detail.append(controls, detailBody);
  wrapper.append(top, detail);
  const stamp = report => report ?
    [report.reportDate, report.announcementDate && `公告 ${report.announcementDate}`,
      report.observedAsOf && `档案已知日 ${report.observedAsOf}`, ...report.sources].filter(Boolean).join(" · ") : "";

  function paintTop() {
    const report = reports.find(report => report.reportDate === topDate.value);
    const selected = (report?.rows || []).filter(row => Number.isFinite(row.valueCny))
      .sort((a, b) => b.valueCny - a.valueCny).slice(0, 5);
    topBody.replaceChildren(bondTermsTable(report, selected));
    if (!report) return;
    topBody.append(statisticList([["报告范围", scopes[report.scope]], ["报告期", report.reportDate],
      ["已取得证券", `${report.metrics.count} 只`], ["前五大权重", formatted(report.metrics.top5Weight, percent)]]),
      el("p", "fund-disclosure-note", `${stamp(report)}。按可得披露金额取前五。剩余期限按报告日计算，未接入同期评级留空。`));
    const source = documents.find(entry => entry.reportDate === report.reportDate);
    if (source && /^https:\/\/pdf\.dfcfw\.com\/pdf\/H2_AN\d+_\d+\.pdf$/i.test(source.url)) {
      const link = el("a", "", "查看本期报告原文");
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      topBody.append(link);
    }
  }

  function paintDetails() {
    const report = reports.find(report => report.reportDate === date.value);
    const selected = (report?.rows || []).filter(row => bondCategory(row) === kind.value);
    detailBody.replaceChildren(bondTermsTable(report, selected));
    const unknown = report?.rows.filter(row => !bondCategory(row)).length;
    detailBody.append(el("p", "fund-disclosure-note", report ?
      `${stamp(report)}。类别未匹配 ${unknown} 条。明细按已核证券类别列示。` :
      "该分类暂无可得报告期。"));
  }

  function syncDates() {
    const available = reports.filter(report => report.rows.some(row => bondCategory(row) === kind.value));
    setOptions(date, available.length ? reportOptions(available) : [["", "暂无可得日期"]], date.value);
    date.disabled = !available.length;
    paintDetails();
  }

  topDate.addEventListener("change", paintTop);
  kind.addEventListener("change", syncDates);
  date.addEventListener("change", paintDetails);
  paintTop();
  syncDates();
  return wrapper;
}

function selectedStockState(collections) {
  const url = new URL(window.location.href);
  const requestedMode = url.searchParams.get("holdingScope");
  const requestedDate = url.searchParams.get("holdingDate");
  const mode = ["quarterly", "full"].includes(requestedMode) && collections[requestedMode].length
    ? requestedMode : collections.quarterly.length ? "quarterly" : "full";
  return {
    mode,
    date: collections[mode].some(report => report.reportDate === requestedDate) ? requestedDate : collections[mode][0]?.reportDate,
    stock: url.searchParams.get("holdingStock"),
    dimension: "sector",
    sortDate: null,
    ascending: false,
  };
}

function rememberStockState(state) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries({
    holdingScope: state.mode, holdingDate: state.date, holdingStock: state.stock,
  })) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(window.history.state, "", url);
}

function stockControlButton(text, target, className = "") {
  const button = el("button", className, text);
  button.type = "button";
  button.addEventListener("click", target);
  return button;
}

function stockNameButton(row, select) {
  const button = stockControlButton(row.name && row.name !== row.code ? row.name : row.code, () => select(row.code), "fund-holding-link");
  button.append(el("small", "", row.code));
  return button;
}

function stockWeightSeries(reports, code, name) {
  const ordered = [...reports].reverse();
  const values = ordered.map(report => {
    const holding = report.rows.find(row => row.code === code);
    return Number.isFinite(holding?.weight) ? holding.weight : !holding && report.scope === "full" ? 0 : null;
  });
  const width = Math.max(920, ordered.length * 68), height = 380, left = 58, right = width - 28, top = 28, bottom = 292;
  const high = Math.max(.01, ...values.filter(Number.isFinite)) * 1.12;
  const x = index => left + index / Math.max(1, ordered.length - 1) * (right - left);
  const y = value => bottom - (value || 0) / high * (bottom - top);
  const frame = el("div", "fund-stock-series");
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, "aria-label": `${name}持仓权重连续变化`,
    role: "slider", tabindex: 0, "aria-valuemin": 1, "aria-valuemax": ordered.length });
  svg.style.minWidth = width + "px";
  const output = el("output", "fund-disclosure-note");
  for (let index = 0; index <= 4; index++) {
    const value = high * index / 4;
    svg.append(svgNode("line", { x1: left, x2: right, y1: y(value), y2: y(value), stroke: "var(--line)" }),
      svgNode("text", { x: left - 9, y: y(value) + 4, "text-anchor": "end" }, Math.round(value * 100) + "%"));
  }
  values.forEach((value, index) => {
    if (value != null && values[index - 1] != null) svg.append(svgNode("line", { x1: x(index - 1), x2: x(index),
      y1: y(values[index - 1]), y2: y(value), stroke: "#0b7774", "stroke-width": 3 }));
    svg.append(svgNode("circle", { cx: x(index), cy: y(value), r: 3.6, fill: "var(--surface)", stroke: value == null ? "#9babb4" : "#0b7774",
      "stroke-width": value == null ? 1.6 : 2, "stroke-dasharray": value == null ? "2 2" : "" }),
    svgNode("text", { x: x(index), y: bottom + 16, "text-anchor": "end", transform: `rotate(-45 ${x(index)} ${bottom + 16})` },
      ordered[index].reportDate));
  });
  const guide = svgNode("line", { y1: top, y2: bottom, stroke: "#405766", "stroke-dasharray": "4 4", visibility: "hidden" });
  const dot = svgNode("circle", { r: 4, fill: "var(--surface)", stroke: "#c9352b", "stroke-width": 2.5, visibility: "hidden" });
  svg.append(guide, dot);
  let selected = values.length - 1;
  function show(index, cursor) {
    selected = Math.min(values.length - 1, Math.max(0, index));
    guide.setAttribute("x1", x(selected));
    guide.setAttribute("x2", x(selected));
    dot.setAttribute("cx", x(selected));
    dot.setAttribute("cy", y(values[selected]));
    for (const marker of [guide, dot]) marker.setAttribute("visibility", cursor ? "visible" : "hidden");
    output.value = `${ordered[selected].reportDate} · ${name} ${values[selected] == null ? "未列示" : formatted(values[selected], percent)}`;
    svg.setAttribute("aria-valuenow", selected + 1);
    svg.setAttribute("aria-valuetext", output.value);
  }
  function pointer(event) {
    const bounds = svg.getBoundingClientRect();
    const coordinate = (event.clientX - bounds.left) / bounds.width * width;
    show(Math.round((coordinate - left) / (right - left) * Math.max(1, ordered.length - 1)), true);
  }
  svg.addEventListener("pointermove", pointer);
  svg.addEventListener("pointerdown", pointer);
  svg.addEventListener("pointerleave", () => show(selected, false));
  svg.addEventListener("keydown", event => {
    const index = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: values.length - 1 }[event.key];
    if (index == null) return;
    event.preventDefault();
    show(index, true);
  });
  show(selected, false);
  frame.append(svg, output);
  return frame;
}

function stockMatrix(reports, state, select, sort) {
  const ordered = [...reports].reverse();
  const ranked = new Map();
  const weights = ordered.map(report => new Map(report.rows.map(row => [row.code, row.weight])));
  for (const report of ordered) for (const row of report.rows) {
    const item = ranked.get(row.code) || { ...row, appearances: 0, max: 0 };
    item.appearances++;
    if (Number.isFinite(row.weight)) item.max = Math.max(item.max, row.weight);
    ranked.set(row.code, item);
  }
  const rows = [...ranked.values()].sort((a, b) => b.appearances - a.appearances || b.max - a.max).slice(0, 20);
  const activeIndex = ordered.findIndex(report => report.reportDate === state.sortDate);
  if (activeIndex >= 0) {
    rows.sort((a, b) => {
      const left = weights[activeIndex].get(a.code), right = weights[activeIndex].get(b.code);
      if (!Number.isFinite(left)) return Number.isFinite(right) ? 1 : 0;
      if (!Number.isFinite(right)) return -1;
      return state.ascending ? left - right : right - left;
    });
  }
  const { frame, body } = createTable(["股票", ...ordered.map(report => report.reportDate)], "fund-stock-matrix");
  frame.querySelectorAll("thead th").forEach((head, index) => {
    if (!index) return;
    const date = ordered[index - 1].reportDate;
    const active = date === state.sortDate;
    head.setAttribute("aria-sort", active ? state.ascending ? "ascending" : "descending" : "none");
    const button = stockControlButton(`${date.slice(2, 7)} ${active ? state.ascending ? "↑" : "↓" : "↕"}`,
      () => sort(date), "fund-holding-link");
    button.setAttribute("aria-label", date + " 按披露权重排序");
    button.setAttribute("aria-pressed", String(active));
    head.replaceChildren(button);
  });
  const scale = Math.max(.01, ...rows.map(row => row.max));
  for (const row of rows) {
    const line = el("tr");
    const label = el("th");
    label.scope = "row";
    label.append(stockNameButton(row, select));
    line.append(label);
    weights.forEach((weight, index) => {
      const value = weight.get(row.code);
      const cell = el("td", "", formatted(value, percent));
      if (Number.isFinite(value)) cell.style.backgroundColor = `rgba(11,119,116,${.12 + value / scale * .76})`;
      cell.title = ordered[index].reportDate + " · " + row.code + " · " + (Number.isFinite(value) ? formatted(value, percent) : "未列示");
      line.append(cell);
    });
    body.append(line);
  }
  return frame;
}

function stockDetailCard(reports) {
  const state = selectedStockState(reports);
  const stack = el("div", "fund-specialist-stack fund-study-wide");
  const preferred = reports.quarterly[0] || reports.full[0];
  stack.append(valuationSummary(preferred, true));
  const toolbar = el("div", "fund-stock-toolbar");
  const scopeGroup = el("div", "fund-report-switch");
  scopeGroup.setAttribute("role", "group");
  scopeGroup.setAttribute("aria-label", "持仓披露范围");
  const industries = el("div", "fund-report-switch");
  industries.setAttribute("role", "group");
  industries.setAttribute("aria-label", "行业层级");
  toolbar.append(scopeGroup, industries);

  const info = reportCard("披露持仓明细与特征");
  const [periodLabel, period] = reportPicker("报告期", reportOptions(reports[state.mode]));
  const heading = el("div", "fund-stock-period");
  const title = info.firstElementChild;
  const note = el("p", "fund-disclosure-note");
  const legend = el("div");
  legend.append(title, note);
  heading.append(legend, periodLabel);
  info.append(heading);
  const holdings = el("div"), changes = el("div", "fund-stock-changes");
  info.append(changes, holdings);
  const matrix = reportCard("个股连续持仓矩阵");
  matrix.append(el("p", "fund-disclosure-note", "连续展示历次披露权重。点击股票查看披露轨迹。"));
  const weights = el("div"), layout = el("div");
  matrix.append(weights, layout);
  stack.append(toolbar, info, matrix);

  const modeButtons = new Map([["quarterly", "季度前十大"], ["full", "完整持仓"]].map(([mode, label]) => {
    const button = stockControlButton(label, () => {
      state.mode = mode;
      if (!reports[mode].some(report => report.reportDate === state.date)) state.date = reports[mode][0].reportDate;
      state.sortDate = null;
      render();
      rememberStockState(state);
    }, "button");
    button.disabled = !reports[mode].length;
    scopeGroup.append(button);
    return [mode, button];
  }));
  const dimButtons = new Map(dimensions.map(([dimension, label]) => {
    const button = stockControlButton(label, () => { state.dimension = dimension; render(); }, "button");
    industries.append(button);
    return [dimension, button];
  }));

  function select(code) {
    state.stock = code;
    rememberStockState(state);
    drawWeights();
  }
  function drawWeights() {
    const reportsForScope = reports[state.mode];
    const row = reportsForScope.flatMap(report => report.rows).find(row => row.code === state.stock);
    weights.replaceChildren(row ? stockWeightSeries(reportsForScope, row.code, row.name || row.code) :
      el("p", "fund-disclosure-note", "请选择股票查看持仓轨迹。"));
  }
  function matrixSort(date) {
    state.ascending = date === state.sortDate && !state.ascending;
    state.sortDate = date;
    drawMatrix();
  }
  function drawMatrix() {
    layout.replaceChildren(stockMatrix(reports[state.mode], state, select, matrixSort),
      el("p", "fund-disclosure-note", "按披露出现次数和最高权重展示最前 20 只。季度空白表示未列前十。"));
  }
  function render() {
    const collection = reports[state.mode];
    const report = collection.find(report => report.reportDate === state.date);
    const prior = collection[collection.indexOf(report) + 1];
    const comparable = prior && report.scope === prior.scope && (report.scope === "top10" || report.scope === "full");
    const observation = comparable ? compareRows(report, prior) : [];
    const entered = new Set(observation.flatMap(({ row, next, last }) => next && !last ? [row.code] : []));
    const chips = (label, rows) => {
      const block = el("div");
      block.append(el("strong", "", label));
      const group = el("p");
      group.append(...(rows.length ? rows.map(row => stockNameButton(row, select)) : [el("em", "", "无")]));
      block.append(group);
      return block;
    };
    setOptions(period, reportOptions(collection), state.date);
    note.textContent = `${scopes[report.scope]} · ${report.reportDate} · ${report.rows.length} 只 · 占净值合计 ${formatted(report.metrics.totalWeight, percent)}`;
    const labels = state.mode === "quarterly" ? ["新进前十", "退出前十"] : ["新进持仓", "退出持仓"];
    changes.replaceChildren(...(comparable ? [chips(labels[0], observation.filter(({ next, last }) => next && !last).map(entry => entry.row)),
      chips(labels[1], observation.filter(({ next, last }) => !next && last).map(entry => entry.row))] :
      [el("p", "fund-disclosure-note", "名单变化待取得两期同口径披露后计算。")]));
    const fields = ["排名", "股票", "代码", "行业/板块", "本期状态", "基金净值占比", "持有市值（万元）", "持有股数",
      "股票总市值（亿元）", "PE(TTM)", "PB(MRQ)", "ROE(TTM)", "G（净利TTM同比）"];
    holdings.replaceChildren(renderRows(fields, report.rows.map((row, i) => {
      const style = row.style || {};
      const status = comparable ? entered.has(row.code) ? labels[0] : "延续" : missing;
      return [String(i + 1).padStart(2, "0"), stockNameButton(row, select), row.code, row.industry?.[state.dimension] || "未映射",
        el("span", entered.has(row.code) ? "fund-stock-tag entered" : "fund-stock-tag", status), formatted(row.weight, percent),
        formatted(Number.isFinite(row.valueCny) ? row.valueCny / 10000 : null), formatted(row.quantity),
        formatted(Number.isFinite(style.marketCapCny) ? style.marketCapCny / 1e8 : null), formatted(style.peTtm), formatted(style.pbMrq),
        formatted(style.roeTtm, percent), formatted(style.growthTtm, percent)];
    }), "fund-stock-table"));
    holdings.firstElementChild.classList.toggle("fund-stock-full-table", state.mode === "full");
    for (const [key, button] of modeButtons) button.setAttribute("aria-pressed", String(key === state.mode));
    for (const [key, button] of dimButtons) button.setAttribute("aria-pressed", String(key === state.dimension));
    drawWeights();
    drawMatrix();
  }
  period.addEventListener("change", () => {
    state.date = period.value;
    render();
    rememberStockState(state);
  });
  render();
  return stack;
}

function stockDisclosureViews(reports) {
  const panel = el("div", "fund-specialist-stack fund-study-wide");
  const group = el("div", "fund-report-switch fund-bond-switch");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "持股分析视图");
  const content = el("div");
  panel.append(group, content);
  const latest = reports.quarterly[0] || reports.full[0];
  const stockProfile = () => {
    const card = reportCard("直接股票画像");
    card.append(el("p", "fund-disclosure-note", `${latest.reportDate} · ${scopes[latest.scope]}`), statisticList([
      ["股票仓位", formatted(latest.metrics.assetWeight, percent)],
      ["披露持股数", `${latest.rows.length} 只`],
      ["披露股票占净值", formatted(latest.metrics.totalWeight, percent)],
    ]));
    const concentrated = reportCard("持仓集中度");
    concentrated.append(statisticList([["前十大占净值", formatted(latest.metrics.top10Weight, percent)],
      ["前五大占净值", formatted(latest.metrics.top5Weight, percent)]]));
    return [card, concentrated, valuationSummary(latest, true)];
  };
  const stockIndustry = () => {
    const card = reportCard("板块与中信一、二、三级行业");
    const series = [...reports.quarterly, ...reports.full].sort((a, b) => b.reportDate.localeCompare(a.reportDate));
    const choices = series.map((row, i) => [String(i), `${row.reportDate} · ${scopes[row.scope]}`]);
    const [timeLabel, time] = reportPicker("报告期", choices);
    const [dimensionLabel, dimension] = reportPicker("行业层级", dimensions);
    const out = el("div");
    card.append(timeLabel, dimensionLabel, out);
    const draw = () => {
      const data = composition(series[Number(time.value)], dimension.value);
      data.open = true;
      out.replaceChildren(data);
    };
    time.addEventListener("change", draw);
    dimension.addEventListener("change", draw);
    draw();
    return [card];
  };
  const stockChanges = () => {
    const card = reportCard("持仓变化");
    const history = reports.quarterly.length > 1 ? reports.quarterly : reports.full;
    if (!history.length) {
      card.append(el("p", "fund-disclosure-note", "暂无同口径披露期。"));
      return [card];
    }
    const [label, date] = reportPicker("报告期", reportOptions(history));
    const out = el("div");
    card.append(label, out);
    const draw = () => {
      const index = history.findIndex(report => report.reportDate === date.value);
      const prior = history[index + 1];
      const current = history[index];
      const data = comparison(current, prior?.scope === current.scope ? prior : null);
      data.open = true;
      out.replaceChildren(data);
    };
    date.addEventListener("change", draw);
    draw();
    return [card];
  };
  const views = [["profile", "权益画像", stockProfile], ["industries", "行业分析", stockIndustry],
    ["holdings", "持股明细", () => [stockDetailCard(reports)]], ["rebalancing", "持仓变化", stockChanges]];
  const buttons = new Map();
  const panels = new Map();
  const query = new URL(window.location.href).searchParams;
  const preferred = query.has("holdingScope") ? "holdings" : query.get("tab");
  function activate(key) {
    const view = views.find(([name]) => name === key);
    if (!panels.has(key)) panels.set(key, view[2]());
    content.replaceChildren(...panels.get(key));
    for (const [name, button] of buttons) button.setAttribute("aria-pressed", String(name === key));
  }
  for (const [key, label] of views) {
    const button = stockControlButton(label, () => activate(key), "button");
    buttons.set(key, button);
    group.append(button);
  }
  activate(views.some(([key]) => key === preferred) ? preferred : "profile");
  return panel;
}

function convertibleFeaturePanel(reports) {
  const card = reportCard("转债高级特征");
  const [label, select] = reportPicker("数据视图", reportOptions(reports));
  const series = [
    { title: "转债估值与交易特征", fields: convertibleFields.slice(0, 3), selected: "conversionPremium" },
    { title: "转债对应正股特征", fields: convertibleFields.slice(3), selected: "underlyingPeTtm" },
  ];
  const history = [...reports].sort((left, right) => left.reportDate.localeCompare(right.reportDate)).map(report => ({
    report,
    features: new Map(convertibleFields.map(([, key]) => [key, weightedConvertibleFeature(report, key)])),
  }));
  const output = el("div");
  card.append(label, output);
  const draw = () => {
    const current = history.find(({ report }) => report.reportDate === select.value);
    if (!current) {
      output.replaceChildren(el("p", "fund-disclosure-note", "该视图暂无同期持仓或行情。"));
      return;
    }
    const { report } = current;
    const throughReport = history.filter(entry => entry.report.reportDate <= report.reportDate);
    output.replaceChildren(el("p", "fund-disclosure-note", `持仓与特征报告期 ${report.reportDate} · 披露转债占净资产 ${formatted(report.metrics.totalWeight, percent)} · 资产表全部转债 ${formatted(report.metrics.assetConvertibleWeight, percent)}`),
      ...series.map(group => convertibleFeatureSection(group, current, throughReport)));
  };
  select.addEventListener("change", draw);
  draw();
  return card;
}

function weightedConvertibleFeature(report, key) {
  const valid = report.rows.filter(row => Number.isFinite(row.features?.[key]) && Number.isFinite(row.weight) && row.weight > 0);
  const weight = valid.reduce((sum, row) => sum + row.weight, 0);
  const value = weight ? valid.reduce((sum, row) => sum + row.weight * row.features[key], 0) / weight : null;
  const dateKey = key === "underlyingVolatility12m" ? "volatilityDate" :
    key.startsWith("underlying") ? "underlyingValuationDate" : "quoteDate";
  const dates = [...new Set(valid.map(row => row.features[dateKey]).filter(Boolean))].sort();
  const quotes = dates.length > 1 ? `${dates[0]} ～ ${dates.at(-1)}` : dates[0] || missing;
  return { value, weight, quotes };
}

function convertibleFeatureSection(group, { report, features }, history) {
  const panel = reportCard(group.title);
  const split = el("div", "fund-convertible-feature-pair");
  const graphic = el("div", "fund-convertible-feature-series");
  graphic.setAttribute("role", "group");
  graphic.setAttribute("aria-label", group.title + "历史");
  const [controlLabel, selector] = reportPicker("历史指标", group.fields.map(([caption, key]) => [key, caption]));
  selector.value = group.selected;
  const chart = el("div");
  graphic.append(controlLabel, chart);
  const header = ["特征", "市值加权均值", "单位", "有该项数据的转债占已披露转债比例", "有该项数据的转债占全部转债比例", "实际行情日"];
  const denominator = report.metrics.assetConvertibleWeight;
  const rows = group.fields.map(([caption, key, formatter]) => {
    const { value, weight, quotes } = features.get(key);
    return [caption, formatted(value, formatter), formatter === percent ? "百分比" : key === "conversionPrice" ? "元" : "倍",
      formatted(report.metrics.totalWeight > 0 ? weight / report.metrics.totalWeight : null, percent),
      formatted(denominator > 0 ? weight / denominator : null, percent), quotes];
  });
  split.append(renderRows(header, rows), graphic);
  panel.append(split, el("p", "fund-disclosure-note", group.fields[0][1].startsWith("underlying")
    ? "正股按转债披露权重加权。行情取报告期当日或此前七天内的最近有效值。正股波动率采用 252 个交易日复权收益。"
    : "市值加权范围为当期可核验的披露转债。覆盖率分别使用已披露转债与资产表全部转债作分母。"));
  const draw = () => {
    const [caption, key, formatter] = group.fields.find(([, field]) => field === selector.value);
    const points = history.map(({ report, features }) => ({ date: report.reportDate, value: features.get(key).value }));
    chart.replaceChildren(convertibleFeatureChart(caption, key, formatter, points));
  };
  selector.addEventListener("change", () => { group.selected = selector.value; draw(); });
  draw();
  return panel;
}

function convertibleFeatureChart(caption, field, formatter, points) {
  const valid = points.filter(point => Number.isFinite(point.value));
  const host = el("div");
  if (!valid.length) {
    host.append(el("p", "fund-disclosure-note", "所选报告期及之前暂无有效历史数据。"));
    return host;
  }
  const start = Date.parse(points[0].date), span = Date.parse(points.at(-1).date) - start;
  const values = valid.map(point => point.value);
  const low = Math.min(...values), high = Math.max(...values);
  const topLabel = formatted(high, formatter), bottomLabel = formatted(low, formatter);
  const left = Math.max(48, 15 + 9 * Math.max(topLabel.length, bottomLabel.length));
  const x = date => left + (span ? (Date.parse(date) - start) / span : .5) * (740 - left);
  const y = value => 145 - (high === low ? .5 : (value - low) / (high - low)) * 118;
  const axis = svgNode("svg", { class: "fund-convertible-feature-chart", viewBox: "0 0 780 180", role: "img",
    "aria-label": `${caption}历史曲线`, "data-feature-series": field });
  axis.append(svgNode("path", { d: `M${left} 20V145H740`, fill: "none", stroke: "#d5dce1" }),
    svgNode("text", { x: left - 8, y: 23, "text-anchor": "end" }, topLabel),
    svgNode("text", { x: left - 8, y: 146, "text-anchor": "end" }, bottomLabel),
    svgNode("text", { x: left, y: 170 }, points[0].date));
  if (span) axis.append(svgNode("text", { x: 740, y: 170, "text-anchor": "end" }, points.at(-1).date));
  let path = "", priorQuarter = null;
  const markers = [];
  for (const { date, value } of points) {
    if (!Number.isFinite(value)) { priorQuarter = null; continue; }
    const quarter = Number(date.slice(0, 4)) * 4 + Math.floor((Number(date.slice(5, 7)) - 1) / 3);
    const join = priorQuarter != null && quarter - priorQuarter === 1;
    path += `${join ? "L" : "M"}${x(date).toFixed(2)},${y(value).toFixed(2)}`;
    priorQuarter = quarter;
    const dot = svgNode("circle", { cx: x(date), cy: y(value), r: 3, fill: "#8f6d42", "data-feature-date": date });
    dot.append(svgNode("title", {}, `${date} · ${caption} ${formatted(value, formatter)}`));
    markers.push(dot);
  }
  axis.append(svgNode("path", { d: path, fill: "none", stroke: "#8f6d42", "stroke-width": 2,
    "vector-effect": "non-scaling-stroke", "data-feature-line": "" }), ...markers);
  host.append(axis, el("p", "fund-disclosure-note", `历史截止 ${valid.at(-1).date}。缺失报告期断线。`));
  return host;
}

function reportDetail(report, isStock, dimension, search, isConvertible) {
  const heading = el("div");
  heading.append(el("h3", "", isStock ? "披露股票持仓明细" : "披露债券持仓明细"));
  const sorted = report.rows.map((position, index) => ({ position, rank: index + 1 }));
  const rows = sorted.filter(({ position }) =>
    !search || [position.code, position.name, position.bondType, position.issuer,
      position.industry?.[dimension], position.underlyingCode, position.underlyingName]
      .some(value => value?.toLowerCase().includes(search)));
  const labels = ["序号", isStock ? "股票" : "债券", "代码", isStock ? "行业" : "券种", "占净值"];
  if (isStock) labels.push("总市值（亿元）", "PE（TTM）", "PB（MRQ）", "ROE（TTM）", "G（净利 TTM 同比）");
  labels.push("持仓市值（万元）", "持有数量");
  if (isConvertible) labels.push(...convertibleFields.map(([caption]) => caption));
  if (!isStock) labels.push("发行主体", "到期日", "正股与发行条款");
  const { frame, body } = createTable(labels);
  let limit = 25;
  const more = el("button", "button", "显示更多持仓");
  more.type = "button";
  function render() {
    body.replaceChildren();
    for (const { position, rank } of rows.slice(0, limit)) {
      const amount = Number.isFinite(position.valueCny) ? position.valueCny / 10000 : null;
      const row = [String(rank), position.name, position.code, isStock ? position.industry?.[dimension] : position.bondType,
        formatted(position.weight, percent)];
      if (isStock) {
        const style = position.style || {};
        const valuationNote = style.valuationDate ? "交易日 " + style.valuationDate : "";
        const financeNote = style.financialReportDate ? "财务报告期 " + style.financialReportDate +
          " · 公告日 " + style.financialAnnouncementDate : "";
        for (const [value, note, format] of [
          [Number.isFinite(style.marketCapCny) ? style.marketCapCny / 1e8 : null, valuationNote, number],
          [style.peTtm, valuationNote, number], [style.pbMrq, valuationNote, number],
          [style.roeTtm, financeNote, percent], [style.growthTtm, financeNote, percent],
        ]) {
          const metric = el("span", "", formatted(value, format));
          if (note) metric.title = note;
          row.push(metric);
        }
      }
      row.push(formatted(amount), formatted(position.quantity));
      if (isConvertible) {
        const features = position.features || {};
        for (const [_, key, formatter] of convertibleFields) {
          const point = el("span", "", formatted(features[key], formatter));
          const traded = key === "underlyingVolatility12m" ? features.volatilityDate :
            key.startsWith("underlying") ? features.underlyingValuationDate : features.quoteDate;
          if (traded) point.title = "数据日期 " + traded;
          row.push(point);
        }
      }
      if (!isStock) row.push(position.issuer, position.maturityDate, termsCell(position));
      tableRow(body, row);
    }
    more.hidden = rows.length <= limit;
  }
  more.addEventListener("click", () => {
    limit += 25;
    render();
  });
  render();
  if (rows.length) heading.append(frame, more);
  else heading.append(el("p", "muted", "此报告期没有匹配的持仓。"));
  return heading;
}

function forConvertibles(reports, disclosure) {
  return reports.map(report => {
    const rows = report.rows.filter(row => row.isConvertible);
    const weights = rows.map(row => row.weight).filter(Number.isFinite);
    const sum = weights.length ? weights.reduce((total, value) => total + value, 0) : null;
    const weight = report.reportDate === disclosure?.asOf ? disclosure.convertibleWeight :
      report.reportDate === disclosure?.priorAsOf && Number.isFinite(disclosure?.convertibleWeight) &&
        Number.isFinite(disclosure.change?.convertibleWeight) ? disclosure.convertibleWeight - disclosure.change.convertibleWeight : null;
    return { ...report, rows, metrics: {
      count: rows.length, weightedCount: weights.length, totalWeight: sum,
      assetConvertibleWeight: weight,
      top5Weight: weights.length ? weights.slice(0, 5).reduce((total, value) => total + value, 0) : null,
    } };
  }).filter(report => report.rows.length);
}

export function holdingsPanel(data, { kind = "both", workspace, disclosure, documents = [] } = {}) {
  const stockReports = data?.stocks || {};
  const bondReports = data?.bonds?.reports || [];
  if (kind === "bonds") {
    const reports = bondData(disclosure);
    if (!bondReports.length && !reports.length) return null;
    const section = el("div", "fund-study-wide fund-specialist-stack");
    if (reports.length) section.append(bondStructurePanel(reports, true));
    section.append(bondHoldingsPair(bondReports, workspace, documents));
    if (reports.length && workspace !== "pure-bond") section.append(bondStructurePanel(reports, false));
    return section;
  }
  if (kind === "stocks") {
    const reports = { quarterly: stockReports.quarterly || [], full: stockReports.full || [] };
    if (!reports.quarterly.length && !reports.full.length) return null;
    return ["mixed-bond", "convertible"].includes(workspace) ? stockDisclosureViews(reports) : stockDetailCard(reports);
  }
  if (kind === "convertible-features") return convertibleFeaturePanel(forConvertibles(bondReports, disclosure));
  const modes = new Map();
  if (kind === "stocks" || kind === "both") {
    modes.set("quarterly", ["季度前十大", stockReports.quarterly || []]);
    modes.set("full", ["半年报 / 年报", stockReports.full || []]);
  }
  if (kind === "both") modes.set("bonds", ["逐券持仓", bondReports]);
  if (kind === "convertibles" || (kind === "both" && workspace === "convertible")) {
    modes.set("convertibles", ["可转债明细", forConvertibles(bondReports, disclosure)]);
  }
  for (const [key, [, reports]] of modes) if (!reports.length) modes.delete(key);
  if (!modes.size) return null;
  const [first] = modes.keys();
  let currentMode = first;
  const title = { convertibles: "可转债逐券披露" }[kind] || "持股与债券明细";
  const card = el("article", "panel fund-study-card fund-study-wide fund-holdings-report");
  card.append(el("h2", "", title));
  const modeGroup = el("div", "fund-range-control");
  const buttons = new Map();
  for (const [key, [caption]] of modes) {
    const button = el("button", "button", caption);
    button.type = "button";
    button.addEventListener("click", () => selectMode(key));
    modeGroup.append(button);
    buttons.set(key, button);
  }
  const period = el("select");
  const dimension = el("select");
  setOptions(dimension, dimensions, "level1");
  const search = el("input");
  search.type = "search";
  search.placeholder = "搜索证券、行业或发行人";
  const controls = el("div", "fund-selection-controls");
  const industry = control("行业层级", dimension);
  controls.append(control("报告期", period), industry, control("筛选当前持仓", search));
  const summary = el("div");
  const detail = el("div");
  const advanced = el("div");
  const note = fold("披露范围、日期与权重口径");
  note.append(el("p", "muted", "季度股票沿用定期报告前十大披露。半年或年度的股票明细与同报告期股票总市值核对后，标记为完整持仓。债券显示资料已披露逐券记录。权重分母为基金净资产，市值统一展示为人民币万元。报告期、公告日与补充档案的已知日期分别显示。"));
  note.append(el("p", "muted", "股票简称为证券档案现名。市值与估值取报告期当日或此前七天内最近有效交易日，ROE 和 G 取当时已公告合并报表。G 使用归母净利润 TTM 和上年同期比值，上年同期为零或亏损时留空。转债发行档案的赎回与回售条款依次列示观察天数、满足天数、触发比例。"));
  if (buttons.size > 1) card.append(modeGroup);
  card.append(controls, summary, detail, advanced, note);

  function getSelected() {
    const collection = modes.get(currentMode)[1];
    const report = collection.find(entry => entry.reportDate === period.value);
    return { collection, report, isStock: currentMode === "quarterly" || currentMode === "full" };
  }

  function renderTable() {
    const { report, isStock } = getSelected();
    detail.replaceChildren(reportDetail(report, isStock, dimension.value, search.value.trim().toLowerCase(),
      currentMode === "convertibles"));
  }

  function renderReport() {
    const { collection, report, isStock } = getSelected();
    const metrics = report.metrics;
    const history = collection[collection.indexOf(report) + 1];
    const openPanels = Array.from(advanced.querySelectorAll(":scope > details")).map(node => node.open);
    const entries = [
      ["报告范围", currentMode === "convertibles" ? "可转债子集 · " + scopes[report.scope] : scopes[report.scope]],
      ["报告期", report.reportDate], ["公告日", report.announcementDate || "未记录"],
      ["已取得证券", number.format(metrics.count) + " 只"], ["占净值合计", formatted(metrics.totalWeight, percent)],
      [isStock ? "前十大权重" : "前五大权重", formatted(isStock ? metrics.top10Weight : metrics.top5Weight, percent)],
    ];
    if (report.observedAsOf) entries.splice(3, 0, ["档案已知日", report.observedAsOf]);
    if (Number.isFinite(metrics.assetWeight)) entries.push(["同报告期资产仓位", formatted(metrics.assetWeight, percent)]);
    summary.replaceChildren(statisticList(entries),
      el("p", "muted", report.sources.join(" · ") + " · 有权重 " + metrics.weightedCount + " 只"));
    industry.hidden = !isStock;
    renderTable();
    const navigate = selectedDate => {
      period.value = selectedDate;
      renderReport();
    };
    advanced.replaceChildren(composition(report, isStock ? dimension.value : null),
      concentrationTrend(collection, navigate), comparison(report, history),
      disclosureHistory(collection, report, isStock ? dimension.value : null, navigate));
    if (isStock) advanced.append(valuationSummary(report));
    Array.from(advanced.children).forEach((node, index) => { node.open = Boolean(openPanels[index]); });
  }

  function selectMode(mode) {
    currentMode = mode;
    const reports = modes.get(mode)[1];
    for (const [key, button] of buttons) {
      button.classList.toggle("active", key === mode);
      button.setAttribute("aria-pressed", String(key === mode));
    }
    setOptions(period, reports.map(report => [report.reportDate, report.reportDate]), period.value);
    renderReport();
  }

  period.addEventListener("change", renderReport);
  dimension.addEventListener("change", renderReport);
  search.addEventListener("input", renderTable);
  selectMode(first);
  return card;
}
