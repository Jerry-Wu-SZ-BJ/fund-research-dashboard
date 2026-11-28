const bondCode = "CBA00101.CS";
const equityCode = "000906.SH";
const dayMs = 86400000;
const formatPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });
const formatNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const number = (value, formatter) => Number.isFinite(value) ? formatter.format(value) : "—";
const average = array => array.length ? array.reduce((sum, value) => sum + value, 0) / array.length : null;
const compound = (items, key) => items.reduce((wealth, point) => wealth * (1 + point[key]), 1);

function node(tag, text, className) {
  const output = document.createElement(tag);
  if (className) output.className = className;
  if (text != null) output.textContent = text;
  return output;
}

function stdev(values) {
  if (values.length < 2) return null;
  const mean = average(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}

function beta(items) {
  if (items.length < 3) return null;
  const fund = average(items.map(point => point.fund));
  const equity = average(items.map(point => point.equity));
  const covariance = items.reduce((sum, point) => sum + (point.fund - fund) * (point.equity - equity), 0);
  const variance = items.reduce((sum, point) => sum + (point.equity - equity) ** 2, 0);
  return variance > 0 ? covariance / variance : null;
}

function capture(items) {
  if (!items.length) return null;
  const equity = compound(items, "equity") ** (1 / items.length) - 1;
  const fund = compound(items, "fund") ** (1 / items.length) - 1;
  return Math.abs(equity) > 1e-12 ? fund / equity : null;
}

export function weeklyEvaluationRows(nav, indices) {
  const benchmark = code => new Map((indices?.find(item => item.code === code)?.points || []).map(point => [point.date, point.value]));
  const bonds = benchmark(bondCode);
  const equities = benchmark(equityCode);
  const rows = new Map();
  for (const { date, value } of [...(nav || [])].sort((a, b) => a.date.localeCompare(b.date))) {
    const t = new Date(`${date}T00:00:00Z`);
    const bond = bonds.get(date);
    const equity = equities.get(date);
    if (!Number.isFinite(t.getTime()) || ![value, bond, equity].every(level => Number.isFinite(level) && level > 0)) continue;
    t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7);
    rows.set(t.toISOString().slice(0, 10), { date, fund: value, bond, equity });
  }
  return [...rows.values()];
}

export function fiveDimensionMetrics(history, years) {
  if (history.length < 13) return null;
  const finish = history.at(-1).date;
  const target = new Date(`${finish}T00:00:00Z`);
  target.setUTCFullYear(target.getUTCFullYear() - years);
  const planned = target.toISOString().slice(0, 10);
  // The screen must not label shorter published history as a longer window.
  if (history[0].date > planned) return null;
  const initial = history.findLastIndex(point => point.date < planned);
  const rows = history.slice(Math.max(0, initial));
  const returns = rows.slice(1).map((next, index) => {
    const previous = rows[index];
    const fund = next.fund / previous.fund - 1;
    const bond = next.bond / previous.bond - 1;
    const equity = next.equity / previous.equity - 1;
    return { fund, equity, proxy: .8 * bond + .2 * equity };
  });
  if (returns.length < 12) return null;
  const equityBeta = beta(returns);
  const excess = returns.map(point => point.fund - point.proxy);
  const tracking = stdev(excess);
  const funds = returns.map(point => point.fund);
  const equity = returns.map(point => point.equity);
  const rolling = Math.min(52, Math.max(13, Math.round(returns.length / years)));
  let wins = 0;
  let winsTotal = 0;
  for (let end = rolling; end <= returns.length; end++) {
    const period = returns.slice(end - rolling, end);
    if (compound(period, "fund") > compound(period, "proxy")) wins++;
    winsTotal++;
  }
  const rollingBetas = [];
  for (let end = 26; end <= returns.length; end++) {
    const value = beta(returns.slice(end - 26, end));
    if (Number.isFinite(value)) rollingBetas.push(value);
  }
  let peak = rows[0], previousPeak = peak, trough = peak, maxDrawdown = 0;
  for (const point of rows) {
    if (point.fund > peak.fund) peak = point;
    const drawdown = point.fund / peak.fund - 1;
    if (drawdown < maxDrawdown) {
      maxDrawdown = drawdown;
      previousPeak = peak;
      trough = point;
    }
  }
  const recovery = maxDrawdown === 0 ? trough : rows.find(point => point.date > trough.date && point.fund >= previousPeak.fund);
  const up = capture(returns.filter(point => point.equity > 0));
  const down = capture(returns.filter(point => point.equity < 0));
  return {
    start: rows[0].date, end: finish, observations: returns.length,
    rollingWinRate: winsTotal ? wins / winsTotal : null, winsTotal,
    alpha: Number.isFinite(equityBeta) ? (average(funds) - equityBeta * average(equity)) * 52 : null,
    informationRatio: tracking > 1e-12 ? average(excess) / tracking * Math.sqrt(52) : null,
    maxDrawdown,
    downside: Math.sqrt(average(funds.map(item => Math.min(item, 0) ** 2)) * 52),
    recoveryDate: recovery?.date, recoveryDays: recovery ? (Date.parse(recovery.date) - Date.parse(trough.date)) / dayMs : null,
    beta: equityBeta, betaVolatility: stdev(rollingBetas), betaCount: rollingBetas.length,
    up, down, captureRatio: Number.isFinite(up) && Number.isFinite(down) && Math.abs(down) > 1e-12 ? up / down : null,
  };
}

function dimensionsTable(name, entries) {
  const card = node("article", null, "panel fund-study-card");
  card.append(node("h3", name));
  const list = node("dl", null, "fund-meta");
  for (const [label, value] of entries) {
    const row = node("div");
    row.append(node("dt", label), node("dd", value));
    list.append(row);
  }
  card.append(list);
  return card;
}

export function evaluationPanel(data) {
  if (!data?.nav || !data.indices?.length) return null;
  const ownData = weeklyEvaluationRows(data.nav, data.indices);
  if (!ownData.length) return null;
  const shell = node("section", null, "fund-study-wide fund-evaluation");
  const header = node("div", null, "fund-section-intro fund-evaluation-heading");
  const label = node("label", "评价窗口");
  const window = node("select");
  for (const years of [1, 3, 5]) {
    const option = node("option", `近${years}年`);
    option.value = years;
    window.append(option);
  }
  window.value = fiveDimensionMetrics(ownData, 3) ? "3" : "1";
  label.append(window);
  header.append(node("h3", "固收+五维评价"), label);
  const output = node("div", null, "fund-study-grid");
  const method = node("details", null, "panel fund-study-fold");
  method.append(node("summary", "方法与代理口径"), node("p",
    "使用基金复权净值、中债新综合财富（总值）和中证800的共同周末观测。周收益代理为80%债券财富指数加20%中证800，权益β和上下行捕获只对中证800。管理能力按资料列举，保留待尽调项目。",
    "fund-disclosure-note"));
  shell.append(header, output, method);
  const asPct = value => number(value, formatPercent);
  const asDec = value => number(value, formatNumber);
  const manager = (data.managers || []).map(item => item.name).filter(Boolean).join("、") || "待核";

  function paint() {
    const value = fiveDimensionMetrics(ownData, Number(window.value));
    if (!value) {
      output.replaceChildren(node("p",
        `选定窗口的完整共同周频历史不足。已发布共同观测范围 ${ownData[0].date} 至 ${ownData.at(-1).date}。`,
        "panel fund-study-wide"));
      return;
    }
    output.replaceChildren(
      node("p", `${value.start} 至 ${value.end} · ${value.observations} 个共同周收益观测`, "fund-study-wide fund-disclosure-note"),
      dimensionsTable("收益能力", [["滚动胜率", `${asPct(value.rollingWinRate)} · ${value.winsTotal} 个窗口`],
        ["Jensen's Alpha（年化）", asPct(value.alpha)], ["信息比率", asDec(value.informationRatio)]]),
      dimensionsTable("风控能力", [["最大回撤（周频）", asPct(value.maxDrawdown)], ["下行标准差（周频年化）", asPct(value.downside)],
        ["修复天数", value.recoveryDate ? `${value.recoveryDays} 天 · ${value.recoveryDate}` : "窗口内尚未修复"]]),
      dimensionsTable("策略稳定性", [["权益 Beta", asDec(value.beta)], ["Beta 波动率", `${asDec(value.betaVolatility)} · ${value.betaCount} 个26周窗口`],
        ["前十大持股 HHI", "缺同报告期前十只证券权重"]]),
      dimensionsTable("市场适应性", [["上涨捕获率", asPct(value.up)], ["下跌捕获率", asPct(value.down)],
        ["上下行捕获比", asDec(value.captureRatio)]]),
      dimensionsTable("管理能力（定性尽调）", [["现任经理", manager], ["基金管理公司", data.company || "待核"],
        ["团队分工、从业和公司支持", "待公开资料核验"]]),
    );
  }
  paint();
  window.addEventListener("change", paint);
  return shell;
}
