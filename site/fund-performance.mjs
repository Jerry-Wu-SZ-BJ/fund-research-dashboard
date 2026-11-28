const periods = [
  ["1m", "近1月", 1], ["3m", "近3月", 3], ["6m", "近6月", 6], ["Ytd", "今年以来"],
  ["1y", "近1年", 12], ["3y", "近3年", 36], ["5y", "近5年", 60],
];
const plainPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const signedPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2,
  signDisplay: "exceptZero" });
const numberText = (formatter, value) => Number.isFinite(value) ? formatter.format(value) : "—";
const decimal = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const svgNamespace = "http://www.w3.org/2000/svg";
const yearMillis = 365.25 * 86400000;

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text != null) result.textContent = text;
  return result;
}

function table(headers, rows, caption) {
  const wrap = node("div", null, "fund-performance-table");
  wrap.tabIndex = 0;
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", caption);
  const grid = node("table", null, "research-table");
  const head = grid.createTHead().insertRow();
  for (const label of headers) {
    const th = node("th", label);
    th.scope = "col";
    head.append(th);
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

function monthsBefore(date, months) {
  const target = new Date(`${date}T00:00:00Z`);
  const day = target.getUTCDate();
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() - months);
  const end = new Date(target);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  target.setUTCDate(Math.min(day, end.getUTCDate()));
  return target.toISOString().slice(0, 10);
}

function eligiblePoints(input) {
  const byDate = new Map();
  for (const point of input) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(point?.date) && Number.isFinite(point?.value) && point.value > 0) byDate.set(point.date, point);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function summarizeCalendar(points, step) {
  const groups = new Map();
  let previous;
  for (const point of points) {
    const label = point.date.slice(0, step);
    if (!groups.has(label)) groups.set(label, { first: previous || point, observations: previous ? [previous] : [], truncated: !previous });
    groups.get(label).observations.push(point);
    previous = point;
  }
  return [...groups.entries()].reverse().flatMap(([label, { first, observations, truncated }]) => {
    const last = observations.at(-1);
    if (first.date === last.date) return [];
    let peak = first.value;
    let drawdown = 0;
    for (const point of observations) {
      peak = Math.max(peak, point.value);
      drawdown = Math.min(drawdown, point.value / peak - 1);
    }
    return [[label, first.date, last.date, last.value / first.value - 1, drawdown, truncated]];
  });
}

function riskStats(points) {
  const first = points[0], last = points.at(-1);
  if (!first || !last || first.date === last.date) return {};
  const years = (Date.parse(last.date) - Date.parse(first.date)) / yearMillis;
  let peak = first.value;
  let drawdown = 0;
  const returns = points.slice(1).map((point, index) => {
    peak = Math.max(peak, point.value);
    drawdown = Math.min(drawdown, point.value / peak - 1);
    return point.value / points[index].value - 1;
  });
  const result = last.value / first.value - 1;
  const annualized = (1 + result) ** (1 / years) - 1;
  const average = returns.reduce((a, b) => a + b, 0) / returns.length;
  const step = returns.length / years;
  const variance = returns.length > 2
    ? returns.reduce((sum, rate) => sum + (rate - average) ** 2, 0) / (returns.length - 1) : null;
  const vol = variance == null ? null : Math.sqrt(variance * (step > 100 ? 252 : 52));
  return { result, annualized, drawdown, vol, sharpe: vol > 0 ? annualized / vol : null, calmar: drawdown < 0 ? annualized / -drawdown : null };
}

function riskCells(data) {
  return [numberText(signedPercent, data.result), numberText(signedPercent, data.annualized),
    numberText(plainPercent, data.vol), numberText(plainPercent, data.drawdown),
    numberText(decimal, data.sharpe), numberText(decimal, data.calmar)];
}

function annualView(points) {
  const chartRow = summarizeCalendar(points, 4).reverse();
  const years = chartRow.map(([year, start, end, value, , partial]) => ({
    year, start, end, value, partial: partial || year === points.at(-1).date.slice(0, 4),
  }));
  const card = node("article", null, "panel fund-performance-annual");
  card.append(node("h3", "年度表现"));
  if (!years.length) {
    card.append(node("p", "暂无年度净值。", "empty"));
    return card;
  }
  const width = Math.max(560, years.length * 58), height = 220;
  const left = 48, right = width - 18, top = 30, bottom = height - 36;
  const lo = Math.min(0, ...years.map(row => row.value)), hi = Math.max(.01, ...years.map(row => row.value));
  const pad = (hi - lo) * .16, min = lo - pad, max = hi + pad;
  const y = value => top + (max - value) / (max - min) * (bottom - top);
  const spacing = (right - left) / years.length;
  const canvas = node("div", null, "fund-annual-scroll");
  const create = (tag, attrs, content) => {
    const item = document.createElementNS(svgNamespace, tag);
    for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
    if (content != null) item.textContent = content;
    return item;
  };
  const svg = create("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "年度收益率柱状图" });
  svg.style.minWidth = Math.min(width, 1050) + "px";
  for (const value of new Set([0, hi, ...(lo < 0 ? [lo] : [])])) {
    svg.append(create("line", { x1: left, x2: right, y1: y(value), y2: y(value), stroke: "var(--line)" }),
      create("text", { x: left - 7, y: y(value) + 4, "text-anchor": "end" }, `${Math.round(value * 100)}%`));
  }
  years.forEach(({ year, start, end, value, partial }, index) => {
    const x = left + spacing * (index + .5);
    const label = numberText(signedPercent, value);
    const bar = create("g", { tabindex: 0, "aria-label": `${year}年 ${label}，${start}至${end}` });
    bar.append(create("title", {}, `${year}：${label}\n${start} — ${end}`),
      create("rect", { x: x - spacing * .28, y: Math.min(y(value), y(0)), width: spacing * .56,
        height: Math.max(1, Math.abs(y(value) - y(0))), fill: value >= 0 ? "#B01625" : "#347466" }),
      create("text", { x, y: value >= 0 ? y(value) - 7 : y(value) + 15, "text-anchor": "middle" }, label),
      create("text", { x, y: height - 12, "text-anchor": "middle" }, year + (partial ? "*" : "")));
    svg.append(bar);
  });
  canvas.append(svg);
  card.append(canvas, node("p", `* 首年按可得净值统计。最新年度截至 ${points.at(-1).date}。`, "fund-disclosure-note"));
  const details = node("details", null, "fund-study-fold");
  const rows = [...years].reverse().map(year => [
    year.year + (year.partial ? "*" : ""), ...riskCells(riskStats(points.filter(row => row.date >= year.start && row.date <= year.end))),
  ]);
  details.append(node("summary", "查看各年度风险收益明细"),
    table(["年度", "年度收益", "年化收益", "年化波动", "最大回撤", "Sharpe", "Calmar"], rows, "各年度风险收益明细"));
  card.append(details);
  return card;
}

function rankingPanel(fund, peers, metrics) {
  const card = node("article", null, "panel fund-performance-peer");
  card.append(node("h3", "同类排名"));
  if (fund.active === false) {
    card.append(node("p", "该基金已退出当前基金池，保留历史净值和年度表现。", "empty"));
    return card;
  }
  const here = (peers || []).filter(row => row.active && row.isPrimary && row.category === fund.category && row.navDate === fund.navDate);
  const product = here.find(row => row.product === fund.product);
  const computed = (row, key) => metrics?.[row.code]?.[`ret${key}`] ?? row[`ret${key}`];
  const ranking = product ? periods.flatMap(([key, label, months]) => {
    const share = computed(product, key);
    const boundary = months ? monthsBefore(fund.navDate, months) : fund.navDate.slice(0, 4) + "-01-01";
    const valid = here.filter(row => row.established && row.established <= boundary).map(row => computed(row, key)).filter(Number.isFinite);
    if (!Number.isFinite(share) || !product.established || product.established > boundary || valid.length < 2) return [];
    valid.sort((a, b) => a - b);
    const half = (valid.length - 1) / 2;
    const middle = (valid[Math.floor(half)] + valid[Math.ceil(half)]) / 2;
    return [{ label, boundary, share, n: valid.length, middle,
      rank: 1 + valid.filter(value => value > share).length, beaten: valid.filter(value => value < share).length / (valid.length - 1) }];
  }) : [];
  if (!ranking.length) {
    card.append(node("p", "同截止日、覆盖完整窗口的同类样本不足。", "empty"));
    return card;
  }
  card.append(node("p", `${fund.category} · 截至 ${fund.navDate}`, "fund-disclosure-note"),
    table(["阶段", "收益", "同类中位数", "同类排名", "超过同类"], ranking.map(row => {
      const graph = node("span", null, "fund-peer-bar");
      const fill = node("i");
      fill.style.width = `${row.beaten * 100}%`;
      graph.append(fill, node("span", numberText(plainPercent, row.beaten)));
      return [row.label, numberText(signedPercent, row.share), numberText(signedPercent, row.middle), `${row.rank} / ${row.n}`, graph];
    }), "同类排名"));
  const complete = node("details", null, "fund-study-fold");
  complete.append(node("summary", "完整排名数据"), table(["阶段", "统计区间", "同类中位收益", "排名分档"], ranking.map(row => [
    row.label, `${row.boundary} — ${fund.navDate}`, numberText(signedPercent, row.middle),
    row.rank / row.n <= .25 ? "前25%" : row.rank / row.n <= .5 ? "25%—50%" : row.rank / row.n <= .75 ? "50%—75%" : "后25%",
  ]), "完整排名数据"));
  const info = node("details", null, "fund-study-fold");
  info.append(node("summary", "排名口径"), node("p", "使用同类同净值截止日的有效区间收益，按产品取代表份额。成立不足比较期的产品排除。收益相同并列，超过同类只计收益严格较低的其他产品。",
    "fund-disclosure-note"));
  card.append(complete, info);
  return card;
}

function monthlyPanel(points) {
  const card = node("article", null, "panel fund-performance-monthly");
  card.append(node("h3", "月度收益、年度回撤与修复"));
  const months = new Map(summarizeCalendar(points, 7).map(([label, , , change]) => [label, change]));
  const years = summarizeCalendar(points, 4);
  if (!years.length) {
    card.append(node("p", "暂无月度收益。", "empty"));
    return card;
  }
  const heat = value => node("span", numberText(signedPercent, value),
    !Number.isFinite(value) || value === 0 ? "fund-month-value" : `fund-month-value ${value > 0 ? "rising" : "falling"}`);
  function recovery(start, end) {
    const window = points.filter(row => row.date >= start && row.date <= end);
    let peak = window[0], deepest = 0, trough, high;
    for (const point of window.slice(1)) {
      if (point.value > peak.value) peak = point;
      const rate = point.value / peak.value - 1;
      if (rate < deepest) { deepest = rate; trough = point; high = peak; }
    }
    if (!trough) return "—";
    const recovered = points.find(row => row.date > trough.date && row.value >= high.value);
    return recovered ? `${Math.round((Date.parse(recovered.date) - Date.parse(trough.date)) / 86400000)}天` : "未修复";
  }
  const body = years.map(([year, start, end, result, drawdown]) => [year, ...Array.from({ length: 12 }, (_, i) =>
    heat(months.get(`${year}-${String(i + 1).padStart(2, "0")}`))), heat(result), numberText(plainPercent, drawdown), recovery(start, end)]);
  card.append(node("p", "红色为上涨、绿色为下跌。当年合计按已有月份复合。", "fund-disclosure-note"),
    table(["年度", ...Array.from({ length: 12 }, (_, i) => `${i + 1}月`), "当年合计", "年度回撤", "修复"], body, "月度收益表"));
  return card;
}

export function renderPerformanceResearch(target, metrics, input = [], { peers, peerMetrics } = {}) {
  const points = eligiblePoints(input);
  const risks = node("article", null, "panel fund-performance-periods");
  risks.append(node("h3", "阶段表现"), node("p", "累计收益 · 波动 · 回撤", "fund-disclosure-note"));
  const horizonRows = periods.map(([key, label, months]) => {
    const last = points.at(-1)?.date;
    const boundary = last && (months ? monthsBefore(last, months) : `${last.slice(0, 4)}-01-01`);
    const start = boundary && points.findLastIndex(point => point.date <= boundary);
    const visible = Number.isInteger(start) && start >= 0 ? riskStats(points.slice(start)) : {};
    const stats = { ...visible, result: metrics[`ret${key}`] ?? visible.result, drawdown: metrics[`mdd${key}`] ?? visible.drawdown };
    if (key === "1y" && Number.isFinite(metrics.vol1y) && !Number.isFinite(visible.vol)) stats.vol = metrics.vol1y;
    return [label, ...riskCells(stats)];
  });
  risks.append(table(["阶段", "累计收益", "年化收益", "年化波动", "最大回撤", "Sharpe", "Calmar"], horizonRows, "阶段表现"),
    node("p", "年化波动用可得净值收益计算，日频按 252、周频按 52 年化。Sharpe 使用年化收益除以年化波动，无风险收益设为 0%。",
      "fund-disclosure-note"));
  const panels = [annualView(points), rankingPanel(metrics, peers, peerMetrics), risks];
  if (metrics.tenureStart && Number.isFinite(metrics.tenureReturn)) {
    const tenureCard = node("article", null, "panel fund-performance-tenure");
    const tenure = node("details", null, "fund-study-fold");
    const tenurePoints = points.filter(point => point.date >= (metrics.tenureNavStart || metrics.tenureStart));
    const length = tenurePoints[0]?.date === metrics.tenureNavStart ? tenurePoints.length : null;
    const annual = length ? riskStats(tenurePoints).annualized : null;
    tenure.append(node("summary", "经理任期表现"), table(["经理 / 管理方式", "实际净值区间", "累计收益", "年化收益", "最大回撤", "净值日"], [
      [(metrics.managers || []).map(manager => manager.name).filter(Boolean).join("、") || "现任经理",
        `${metrics.tenureNavStart || metrics.tenureStart} — ${metrics.navDate || "—"}`, numberText(signedPercent, metrics.tenureReturn),
        numberText(signedPercent, annual), numberText(plainPercent, metrics.tenureDrawdown), length ?? "—"],
    ], "经理任期表现"), node("p", "任期采用实际首末有效净值。", "fund-disclosure-note"));
    tenureCard.append(tenure);
    panels.push(tenureCard);
  }
  panels.push(monthlyPanel(points));
  target.replaceChildren(...panels);
}
