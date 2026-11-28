import { loadProfile, queryFunds } from "./data.mjs";
import { pairedCorrelation, profilePoints } from "./compare.mjs?v=20261128.6";

const chartColors = ["#176bcb", "#b97b28"];
const windows = [["1m", "近1月"], ["3m", "近3月"], ["6m", "近6月"], ["ytd", "今年以来"],
  ["1y", "近1年"], ["3y", "近3年"], ["5y", "近5年"], ["all", "共同历史"]];
const dimensions = [["marketCap", "股票市值"], ["pb", "估值 PB"], ["roe", "盈利 ROE"],
  ["activity", "相对不调仓情形的持仓变化幅度"], ["concentration", "前十大A股占已披露A股比例"],
  ["persistence", "上期持股本期仍持有的比例"], ["industryStability", "行业配置稳定程度（同类分位）"]];
const validFundCode = /^\d{6}\.(OF|SH|SZ)$/;
const labels = Object.fromEntries(windows);
const number = value => Number.isFinite(value) ? value.toFixed(3) : "—";
const pct = value => Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "暂无有效值";
const signedPct = value => `${value > 0 ? "+" : ""}${(value * 100).toFixed(2)}%`;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function beginning(end, range) {
  if (range === "all") return "";
  if (range === "ytd") return `${end.slice(0, 4)}-01-01`;
  const [year, month, day] = end.split("-").map(Number);
  const length = {"1m": 1, "3m": 3, "6m": 6, "1y": 12, "3y": 36, "5y": 60}[range] || 36;
  const date = new Date(Date.UTC(year, month - 1 - length, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.toISOString().slice(0, 10);
}

export function pairNav(left, right, range) {
  const rightByDate = new Map(right.map(point => [point.date, point.value]));
  const common = left.filter(point => rightByDate.has(point.date));
  if (common.length < 2) return { points: [], reason: "共同净值日期不足2个，暂无法对比。" };
  const end = common.at(-1).date;
  const boundary = beginning(end, range);
  const selected = common.filter(point => point.date >= boundary);
  const previous = boundary && common.findLast(point => point.date < boundary);
  if (previous && (range === "ytd" || selected[0]?.date > boundary)) selected.unshift(previous);
  if (selected.length < 2) return { points: [], reason: "所选区间共同净值不足2个，请扩大区间。" };
  const start = selected[0].date;
  const leftBase = selected[0].value, rightBase = rightByDate.get(start);
  const points = selected.map(point => ({ date: point.date, values: [point.value / leftBase, rightByDate.get(point.date) / rightBase] }));
  const clip = rows => rows.filter(point => point.date >= start && point.date <= end);
  const correlation = pairedCorrelation(clip(left), clip(right));
  return { points, start, end, releases: [left.at(-1).date, right.at(-1).date],
    returns: points.at(-1).values.map(value => value - 1), correlation };
}

function weightedMedian(rows, total, getValue) {
  const valid = rows.map(row => [getValue(row), row.weight]).filter(([value]) => Number.isFinite(value))
    .sort((a, b) => a[0] - b[0]);
  const coverage = valid.reduce((sum, row) => sum + row[1], 0);
  if (!total || coverage / total < .8) return null;
  let accumulated = 0;
  for (const [value, weight] of valid) {
    accumulated += weight;
    if (accumulated >= coverage / 2) return value;
  }
  return null;
}

export function portraitWindow(profile, asOf, range) {
  const start = beginning(asOf, range);
  const reports = (profile?.holdings?.stocks?.full || []).filter(report => report.scope === "full"
    && report.reportDate >= start && report.reportDate <= asOf).sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  const observations = reports.map(report => {
    const stocks = (report.rows || []).filter(row => /^[0236]\d{5}\.(SZ|SH)$/.test(row.code)
      && Number.isFinite(row.weight) && row.weight > 0);
    const total = stocks.reduce((sum, row) => sum + row.weight, 0);
    if (!(total > 0)) return null;
    const marketCap = weightedMedian(stocks, total, row => row.style?.marketCapCny > 0 ? row.style.marketCapCny / 1e8 : null);
    const pb = weightedMedian(stocks, total, row => row.style?.pbMrq > 0 ? row.style.pbMrq : null);
    const roe = weightedMedian(stocks, total, row => row.style?.roeTtm);
    const concentration = [...stocks].sort((a, b) => b.weight - a.weight).slice(0, 10).reduce((sum, row) => sum + row.weight, 0) / total;
    const industry = new Map();
    for (const row of stocks) {
      const label = row.industry?.level1 || "未映射";
      industry.set(label, (industry.get(label) || 0) + row.weight / total);
    }
    return { date: report.reportDate, industry, metrics: { marketCap, pb, roe, concentration } };
  }).filter(Boolean);
  const result = { dates: observations.map(row => row.date), values: {}, industry: null };
  for (const [key] of dimensions) {
    const values = observations.map(row => row.metrics[key]).filter(Number.isFinite);
    result.values[key] = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  }
  if (observations.length) {
    result.industry = new Map();
    for (const row of observations) {
      for (const [key, value] of row.industry) result.industry.set(key, (result.industry.get(key) || 0) + value / observations.length);
    }
  }
  return result;
}

function svg(tag, properties = {}, text) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(properties)) el.setAttribute(key, value);
  if (text != null) el.textContent = text;
  return el;
}

function legend(names) {
  const box = node("div", null, "fund-peer-legend");
  for (const [index, name] of names.entries()) {
    const item = node("span");
    const mark = node("i");
    mark.style.backgroundColor = chartColors[index];
    item.append(mark, name);
    box.append(item);
  }
  return box;
}

function plot(points, names) {
  const wrap = node("div", null, "fund-peer-plot");
  const graphic = svg("svg", { viewBox: "0 0 900 250", role: "img", tabindex: "0", "aria-label": "两只基金的复权净值对比，起点为1" });
  const values = points.flatMap(point => point.values);
  const minimum = Math.min(...values, .99), maximum = Math.max(...values, 1.01);
  const x = index => 54 + index / (points.length - 1) * 822;
  const y = value => 24 + (maximum - value) / (maximum - minimum) * 184;
  for (let i = 0; i < 5; i++) {
    const value = minimum + (maximum - minimum) * i / 4;
    graphic.append(svg("line", {x1: 54, x2: 876, y1: y(value), y2: y(value), class: "fund-peer-gridline"}),
      svg("text", {x: 45, y: y(value) + 4, "text-anchor": "end"}, value.toFixed(2)));
  }
  const ticks = new Set(Array.from({length: 7}, (_, index) => Math.round(index / 6 * (points.length - 1))));
  for (const index of ticks) {
    const anchor = !index ? "start" : index === points.length - 1 ? "end" : "middle";
    graphic.append(svg("text", {x: x(index), y: 238, "text-anchor": anchor}, points[index].date.slice(0, 7)));
  }
  for (const [slot, color] of chartColors.entries()) {
    graphic.append(svg("polyline", { points: points.map((point, index) => `${x(index)},${y(point.values[slot])}`).join(" "),
      stroke: color, "stroke-width": 2.5, fill: "none", "vector-effect": "non-scaling-stroke" }));
  }
  const line = svg("line", {y1: 24, y2: 208, class: "fund-peer-marker"});
  const dots = chartColors.map(color => svg("circle", {r: 4, fill: "white", stroke: color, "stroke-width": 2}));
  graphic.append(line, ...dots);
  const details = node("p", null, "fund-peer-hover");
  details.setAttribute("role", "status");
  let current = points.length - 1;
  const move = index => {
    current = Math.max(0, Math.min(points.length - 1, index));
    const point = points[current], at = x(current);
    line.setAttribute("x1", at);
    line.setAttribute("x2", at);
    dots.forEach((dot, i) => {
      dot.setAttribute("cx", at);
      dot.setAttribute("cy", y(point.values[i]));
    });
    details.textContent = `${point.date} · ${names.map((name, i) => `${name} ${number(point.values[i])}`).join(" · ")}`;
  };
  graphic.addEventListener("pointermove", event => {
    const box = graphic.getBoundingClientRect();
    move(Math.round(((event.clientX - box.left) / Math.max(1, box.width) * 900 - 54) / 822 * (points.length - 1)));
  });
  graphic.addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    move(event.key === "Home" ? 0 : event.key === "End" ? points.length - 1 : current + (event.key === "ArrowLeft" ? -1 : 1));
  });
  move(current);
  wrap.append(legend(names), graphic, details);
  return wrap;
}

function fold(summary, child) {
  const details = node("details", null, "fund-study-fold");
  details.append(node("summary", summary), child);
  return details;
}

function table(headers, rows) {
  const wrap = node("div", null, "table-scroll");
  const item = node("table", null, "research-table");
  const heading = item.createTHead().insertRow(), body = item.createTBody();
  for (const label of headers) heading.append(node("th", label));
  for (const values of rows) {
    const line = body.insertRow();
    for (const [index, value] of values.entries()) line.append(node(index ? "td" : "th", value));
  }
  wrap.append(item);
  return wrap;
}

function figure(title, caption, names) {
  const box = node("figure", null, "fund-peer-feature");
  const header = node("figcaption");
  header.append(node("h4", title), node("p", caption), legend(names));
  box.append(header);
  return box;
}

function pairedBars(label, values) {
  const row = node("div", null, "fund-peer-bar-row");
  const series = node("div");
  for (const [index, value] of values.entries()) {
    const line = node("div", null, "fund-peer-bar-line"), track = node("span");
    if (Number.isFinite(value)) {
      const bar = node("i");
      bar.style.width = `${value * 100}%`;
      bar.style.backgroundColor = chartColors[index];
      track.append(bar);
    }
    line.append(track, node("small", Number.isFinite(value) ? pct(value) : "基准不可比"));
    series.append(line);
  }
  row.append(node("strong", label), series);
  return row;
}

function profileResult(profiles, names, codes, asOf, profileRange) {
  const paired = node("section", null, "fund-peer-portrait");
  paired.setAttribute("aria-label", "两只基金画像对照");
  const mapped = profiles.map(profile => portraitWindow(profile, asOf, profileRange));
  for (const [index, portrait] of mapped.entries()) {
    const row = node("p"), label = node("strong", `${names[index]} · ${codes[index]}`);
    const coverage = portrait.dates.length ? `${labels[profileRange]} · ${portrait.dates[0]} 至 ${portrait.dates.at(-1)} · ${portrait.dates.length}期已核完整披露` : "窗口无有效披露";
    row.append(label, `　${coverage}`);
    paired.append(row);
  }
  const grid = node("div", null, "fund-peer-portrait-grid");
  const style = figure("七维画像分位对照", `${labels[profileRange]} · 公共数据缺少同口径分位样本`, names);
  const industries = figure("行业权重对照", `${labels[profileRange]} · 主要行业 · 占各自A股持仓`, names);
  const axis = node("div", null, "fund-peer-axis");
  axis.append(...["0", "25", "50", "75", "100"].map(label => node("span", label)));
  style.append(axis, ...dimensions.map(([, label]) => pairedBars(label, [null, null])));
  const reportWeights = mapped.map(item => item.industry);
  const byUnion = [...new Set(reportWeights.flatMap(weights => weights ? [...weights.keys()] : []))]
    .sort((a, b) => Math.max(...reportWeights.map(data => data?.get(b) || 0)) - Math.max(...reportWeights.map(data => data?.get(a) || 0)));
  const groups = byUnion.filter(name => name !== "未映射").slice(0, 10);
  if (byUnion.includes("未映射")) groups.push("未映射");
  const industryRows = groups.map(name => [name, reportWeights.map(weights => weights ? weights.get(name) || 0 : null)]);
  if (byUnion.length > groups.length) {
    const selected = new Set(groups);
    industryRows.push(["其他行业", reportWeights.map(weights => weights
      ? [...weights].reduce((sum, [label, weight]) => sum + (selected.has(label) ? 0 : weight), 0) : null)]);
  }
  if (groups.length) {
    const weightsAxis = node("div", null, "fund-peer-axis");
    weightsAxis.append(...["0%", "25%", "50%", "75%", "100%"].map(label => node("span", label)));
    industries.append(weightsAxis, ...industryRows.map(([label, values]) => pairedBars(label, values)));
  }
  else industries.append(node("p", "当前窗口没有完整的A股行业权重。", "fund-disclosure-note"));
  industries.append(node("p", "分母为各自窗口的已披露A股持仓，行业权重在A股内部归一。无可核行业标签的持仓计入未映射。", "fund-disclosure-note"));
  grid.append(style, industries);
  const distance = node("div", null, "fund-peer-distance");
  distance.append(node("span", "画像差异"), node("strong", "暂不可合并"), node("p", "缺少同覆盖期、同A/H组的全样本分位，保留可核的披露实际值。"));
  const format = (key, value) => !Number.isFinite(value) ? "暂无有效值" : key === "marketCap" ? `${value.toFixed(0)}亿元` : key === "pb" ? `${value.toFixed(1)}倍` : pct(value);
  paired.append(grid, distance, fold("查看七维原值、分位及样本数", table(["窗口平均特征", ...names],
    dimensions.map(([key, label]) => [label, ...mapped.map(item => format(key, item.values[key]))]))));
  if (groups.length) paired.append(fold("查看主要行业权重数据（A股内部归一）",
    table(["行业", ...names.map(name => `${name} · 占A股持仓`)], industryRows.map(([name, values]) => [name, ...values.map(pct)]))));
  return paired;
}

function navResult(names, codes, nav, period) {
  const result = pairNav(nav[0].points, nav[1].points, period);
  const panel = node("div");
  const namesHeader = node("div", null, "fund-peer-names");
  for (const [index, name] of names.entries()) {
    if (index) namesHeader.append(node("span", "对比"));
    const label = node("strong", name);
    label.append(node("small", codes[index]));
    namesHeader.append(label);
  }
  panel.append(namesHeader);
  if (!result.points.length) {
    panel.append(node("p", result.reason, "fund-disclosure-note"));
    return panel;
  }
  const [left, right] = result.returns, { value: coefficient, n, reason } = result.correlation;
  const metrics = node("div", null, "fund-peer-metrics");
  for (const [label, value, help] of [["同区间收益相关系数", Number.isFinite(coefficient) ? number(coefficient) : "暂不可算", reason || "越接近 +1，历史涨跌越同步"],
    [`${names[0]} · 区间收益`, signedPct(left)], [`${names[1]} · 区间收益`, signedPct(right)],
    ["区间收益差（百分点）", ((left - right) * 100).toFixed(2), "本基金累计收益减对比基金累计收益"]]) {
    const item = node("div");
    item.append(node("span", label), node("strong", value));
    if (help) item.append(node("small", help));
    metrics.append(item);
  }
  const hint = nav.every(source => source.daily) ? "" : " · 含周末净值序列";
  const dates = `共同区间 ${result.start} 至 ${result.end} · ${result.points.length}个共同净值日 / ${n}个有效同起止收益区间 · 起点均归一为1${hint}`;
  panel.append(metrics, node("p", dates, "fund-disclosure-note"), plot(result.points, names),
    fold("数据日期与计算口径", node("p", `净值最新日：本基金 ${result.releases[0]}，对比基金 ${result.releases[1]}。图表使用共同日期，起点取窗口边界当日或此前最近共同净值，今年以来从上一年末起算。仅配对收益区间两端日期完全相同的记录，至少12个有效配对样本。`, "fund-disclosure-note")));
  return panel;
}

function setComparison(code, window) {
  const url = new URL(location.href);
  url.searchParams.set("compare", code);
  url.searchParams.set("compareWindow", window);
  history.replaceState(null, "", url);
}

export function peerComparePanel({ snapshot, row, profile }) {
  if (!snapshot || !row?.code || !profile) return null;
  const parameters = new URLSearchParams(location.search);
  const code = (parameters.get("compare") || "").toUpperCase();
  if (!validFundCode.test(code) || code === row.code) return null;
  const panel = node("section", null, "panel fund-study-card fund-study-wide fund-peer-compare");
  panel.setAttribute("aria-label", "两只基金联动对比");
  const portraitControl = node("select");
  portraitControl.setAttribute("aria-label", "画像区间");
  for (const key of ["1y", "3y", "5y", "all"]) {
    const option = node("option", labels[key]);
    option.value = key;
    portraitControl.append(option);
  }
  portraitControl.value = ["1y", "3y", "5y", "all"].includes(parameters.get("profileWindow")) ? parameters.get("profileWindow") : "3y";
  const portraitHeading = node("h3", `画像相似基金 · ${labels[portraitControl.value]}`);
  const header = node("header", null, "fund-peer-controls");
  const portraitLabel = node("label", "画像区间 ");
  portraitLabel.append(portraitControl);
  header.append(portraitHeading, portraitLabel);
  panel.append(header, node("p", "同实际披露区间、同A/H市场组。不按个股重合排序。", "fund-disclosure-note"));
  const output = node("div", null, "fund-peer-output");
  const status = node("p", "选择相关性分析后读取两只基金的净值。", "fund-disclosure-note");
  status.setAttribute("role", "status");
  panel.append(status, output);

  const menu = node("select");
  menu.dataset.pairWindow = "";
  menu.setAttribute("aria-label", "两只基金净值对比区间");
  for (const [key, label] of windows) {
    const option = node("option", label);
    option.value = key;
    menu.append(option);
  }
  menu.value = Object.hasOwn(labels, parameters.get("compareWindow")) ? parameters.get("compareWindow") : "3y";
  const renderComparison = async () => {
    status.textContent = "正在读取所选基金的已有画像及净值…";
    try {
      const peer = snapshot.apiUrl ? (await queryFunds(snapshot, { code })).rows[0] : snapshot.funds.rows.find(candidate => candidate.code === code);
      if (!panel.isConnected) return;
      if (row.active === false || peer?.active === false) {
        const link = node("a", "查看历史净值对比");
        link.href = `./compare.html?${new URLSearchParams({codes: `${row.code},${code}`, mode: "history", list: parameters.get("list") || ""})}`;
        status.replaceChildren("所选组合已退出当前基金对比。", link);
        return;
      }
      if (!peer || !snapshot.apiUrl && !peer.profile) throw new Error("所选对比基金暂无可读取的净值画像");
      const peerProfile = await loadProfile(snapshot, peer.profile, peer.code);
      if (!panel.isConnected) return;
      const names = [row.name || row.code, peer.name || peer.code], codes = [row.code, peer.code];
      const today = (snapshot.manifest.asOf || snapshot.manifest.generatedAt || "1990-01-01").slice(0, 10);
      const controls = node("div", null, "fund-peer-controls");
      const label = node("label", "净值区间 ");
      label.append(menu);
      controls.append(node("h4", "净值走势与相关性"), label);
      const navOutput = node("div"), portraitOutput = node("div"), data = [profilePoints(profile), profilePoints(peerProfile)];
      const paintNav = () => {
        setComparison(code, menu.value);
        navOutput.replaceChildren(navResult(names, codes, data, menu.value));
      };
      const paintProfile = () => {
        const range = portraitControl.value;
        portraitHeading.textContent = `画像相似基金 · ${labels[range]}`;
        portraitOutput.replaceChildren(profileResult([profile, peerProfile], names, codes, today, range));
      };
      portraitControl.addEventListener("change", () => {
        const url = new URL(location.href);
        url.searchParams.set("profileWindow", portraitControl.value);
        history.replaceState(null, "", url);
        paintProfile();
      });
      const current = node("section", null, "fund-peer-selected");
      const peerLink = node("a", names[1]);
      const peerDetail = new URLSearchParams({code, tab: "profile", profileWindow: portraitControl.value});
      const savedList = parameters.get("list");
      if (savedList) peerDetail.set("list", savedList);
      peerLink.href = `./fund.html?${peerDetail}`;
      const jump = node("button", "对比画像与净值", "button");
      jump.type = "button";
      jump.setAttribute("aria-pressed", "true");
      const pair = node("section", null, "fund-peer-selection");
      jump.addEventListener("click", () => pair.scrollIntoView({block: "start", behavior: "smooth"}));
      current.append(node("span", "已选对比基金"), peerLink, node("span", code), jump);
      const ranks = fold("展开分位对照 · 本基金与相似基金", table(["基金", ...dimensions.map(([, title]) => title)],
        names.map(name => [name, ...dimensions.map(() => "—")])));
      pair.append(node("h3", "同一对基金，一起看画像与净值"), node("h4", `${names[0]} 与 ${names[1]} · 画像对照`),
        portraitOutput, controls, navOutput);
      menu.addEventListener("change", paintNav);
      output.replaceChildren(current, ranks, pair);
      paintProfile();
      paintNav();
      status.remove();
    } catch (error) {
      if (!panel.isConnected) return;
      const retry = node("button", "重试净值对比", "button");
      retry.type = "button";
      retry.addEventListener("click", renderComparison, {once: true});
      status.replaceChildren(`净值对比未完成：${error.message}。`, retry);
    }
  };
  queueMicrotask(() => {
    const tab = panel.closest('[role="tabpanel"]');
    if (!tab || !tab.hidden) { if (panel.isConnected) void renderComparison(); return; }
    const visibility = new MutationObserver(() => {
      if (!panel.isConnected || !tab.hidden) {
        visibility.disconnect();
        if (panel.isConnected) void renderComparison();
      }
    });
    visibility.observe(tab, {attributes: true, attributeFilter: ["hidden"]});
  });
  return panel;
}
