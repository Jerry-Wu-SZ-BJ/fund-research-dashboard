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

function valuationSummary(report) {
  const panel = fold("持仓估值与盈利能力");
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
  panel.append(statisticList([
    ["加权 PE（TTM）", formatted(weighted(pe, "peTtm"))],
    ["调和 PE（TTM）", formatted(harmonic ? 1 / harmonic : null)],
    ["100 倍封顶 PE", formatted(weighted(pe, "peTtm", value => Math.min(value, 100)))],
    ["PE 中位数", formatted(median)],
    ["加权 PB（MRQ）", formatted(weighted(pb, "pbMrq"))],
    ["加权 ROE（TTM）", formatted(weighted(roe, "roeTtm"), percent)],
    ["加权 G（净利 TTM 同比）", formatted(weighted(growth, "growthTtm"), percent)],
  ]), el("p", "muted", "有效样本 · PE " + pe.length + " 只 · PB " + pb.length +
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

function convertibleSummary(report) {
  const panel = el("div");
  const entries = convertibleFields.slice(1).map(([caption, key, formatter]) => {
    const valid = report.rows.filter(row => Number.isFinite(row.features?.[key]) && Number.isFinite(row.weight) && row.weight > 0);
    const total = valid.reduce((sum, row) => sum + row.weight, 0);
    const value = total ? valid.reduce((sum, row) => sum + row.weight * row.features[key], 0) / total : null;
    return ["加权" + caption, formatted(value, formatter) + (valid.length ? " · " + valid.length + " 只" : "")];
  });
  panel.append(el("h3", "", "转债持仓与正股特征"), statisticList(entries));
  panel.append(el("p", "muted", "特征取报告期当日或此前七天内最近有效交易日，各字段分别按有效记录的净值权重加权。正股波动率用 252 个交易日复权收益计算。"));
  return panel;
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

function forConvertibles(reports) {
  return reports.map(report => {
    const rows = report.rows.filter(row => row.isConvertible);
    const weights = rows.map(row => row.weight).filter(Number.isFinite);
    const sum = weights.length ? weights.reduce((total, value) => total + value, 0) : null;
    return { ...report, rows, metrics: {
      count: rows.length, weightedCount: weights.length, totalWeight: sum,
      top5Weight: weights.length ? weights.slice(0, 5).reduce((total, value) => total + value, 0) : null,
    } };
  }).filter(report => report.rows.length);
}

export function holdingsPanel(data, { kind = "both", workspace } = {}) {
  const stockReports = data?.stocks || {};
  const bondReports = data?.bonds?.reports || [];
  const modes = new Map();
  if (kind === "stocks" || kind === "both") {
    modes.set("quarterly", ["季度前十大", stockReports.quarterly || []]);
    modes.set("full", ["半年报 / 年报", stockReports.full || []]);
  }
  if (kind === "bonds" || kind === "both") modes.set("bonds", ["逐券持仓", bondReports]);
  if (kind === "convertibles" || (kind === "both" && workspace === "convertible")) {
    modes.set("convertibles", ["可转债明细", forConvertibles(bondReports)]);
  }
  for (const [key, [, reports]] of modes) if (!reports.length) modes.delete(key);
  if (!modes.size) return null;
  const [first] = modes.keys();
  let currentMode = first;
  const title = { stocks: "持股分析", bonds: "逐券持仓", convertibles: "可转债逐券披露" }[kind] || "持股与债券明细";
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
    if (currentMode === "convertibles") summary.append(convertibleSummary(report));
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
