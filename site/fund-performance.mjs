const periods = [
  ["1m", "近1月", 1], ["3m", "近3月", 3], ["6m", "近6月", 6], ["Ytd", "今年以来"],
  ["1y", "近1年", 12], ["3y", "近3年", 36], ["5y", "近5年", 60],
];
const plainPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const signedPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2,
  signDisplay: "exceptZero" });
const numberText = (formatter, value) => Number.isFinite(value) ? formatter.format(value) : "—";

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
    for (const value of row) tr.insertCell().textContent = value;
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

function calendarRows(points, step) {
  return summarizeCalendar(points, step).map(([label, first, last, change, drawdown, truncated]) => [
    `${label}${truncated ? "（区间不全）" : ""}`, `${first} 至 ${last}`, numberText(signedPercent, change), numberText(plainPercent, drawdown),
  ]);
}

function chartPreset(target, points, metrics) {
  const strip = node("div", null, "fund-range-control");
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", "净值图观察区间");
  const chart = target.closest(".fund-performance-shell").querySelector("#fund-curve");
  const start = chart.querySelector('input[aria-label="区间起点"]');
  const end = chart.querySelector('input[aria-label="区间终点"]');
  if (!start || !end || points.length < 2) return null;
  const last = points.at(-1).date;
  const choices = [...periods.slice(0, 5), ["all", "可得历史"]];
  const result = node("p", null, "fund-range-result");
  result.setAttribute("role", "status");
  const buttons = [];
  for (const [id, label, months] of choices) {
    const button = node("button", label, "button");
    button.type = "button";
    button.setAttribute("aria-pressed", String(id === "all"));
    button.addEventListener("click", () => {
      const date = months ? monthsBefore(last, months) : id === "Ytd" ? `${last.slice(0, 4)}-01-01` : null;
      const index = date ? Math.max(0, points.findIndex(point => point.date > date) - 1) : 0;
      end.value = `${points.length - 1}`;
      end.dispatchEvent(new Event("input", { bubbles: true }));
      start.value = `${index}`;
      start.dispatchEvent(new Event("input", { bubbles: true }));
      for (const item of buttons) item.setAttribute("aria-pressed", String(item === button));
      result.textContent = id === "all" ? "" : `全量净值的${label}收益 ${numberText(signedPercent, metrics[`ret${id}`])}`;
    });
    buttons.push(button);
    strip.append(button);
  }
  function clearPreset() {
    for (const button of buttons) button.setAttribute("aria-pressed", "false");
    result.textContent = "";
  }
  chart.querySelectorAll("input[type=range]").forEach(input => input.addEventListener("input", clearPreset));
  chart.querySelector(".chart-controls button")?.addEventListener("click", () => {
    clearPreset();
    buttons.at(-1).setAttribute("aria-pressed", "true");
  });
  strip.append(result);
  return strip;
}

export function renderPerformanceResearch(target, metrics, input = []) {
  target.closest(".fund-performance-shell").querySelector(".fund-range-control")?.remove();
  const points = eligiblePoints(input);
  const preset = chartPreset(target, points, metrics);
  if (preset) target.closest(".fund-performance-shell").querySelector("#fund-nav-chart-title").closest(".section-head").after(preset);
  const risks = node("article", null, "panel");
  risks.append(node("h3", "分期限风险收益"));
  risks.append(table(["区间", "累计收益", "最大回撤", "年化波动"], periods.map(([key, label]) => [
    label, numberText(signedPercent, metrics[`ret${key}`]), numberText(plainPercent, metrics[`mdd${key}`]),
    key === "1y" ? numberText(plainPercent, metrics.vol1y) : "—",
  ]), "分期限风险收益"));
  risks.append(node("p", `份额净值截至 ${metrics.navDate || "—"}。区间指标按后台实际复权净值计算。`, "fund-disclosure-note"));
  if (metrics.tenureStart && Number.isFinite(metrics.tenureReturn)) {
    const tenure = node("details", null, "fund-study-fold");
    tenure.append(node("summary", "经理任期表现"), table(["经理任期", "净值区间开始", "任期累计收益", "任期最大回撤"], [
      [`${metrics.tenureStart} 至 ${metrics.navDate || "—"}`, metrics.tenureNavStart || "—",
        numberText(signedPercent, metrics.tenureReturn), numberText(plainPercent, metrics.tenureDrawdown)],
    ], "经理任期表现"));
    risks.append(tenure);
  }
  const panels = [risks];
  if (points.length >= 2) {
    const calendar = node("article", null, "panel");
    calendar.append(node("h3", "年度表现"), node("p", "年度和月度明细按各周最后可得净值计算。表内日期为实际观测日，未完结年度仅展示截至最新净值的区间。", "fund-disclosure-note"));
    for (const [step, title] of [[4, "查看各年度风险收益明细"], [7, "月度收益与回撤"]]) {
      const details = node("details", null, "fund-study-fold");
      details.append(node("summary", title), table(["期间", "实际净值区间", "复权净值收益", "区间最大回撤"],
        calendarRows(points, step), title));
      calendar.append(details);
    }
    panels.push(calendar);
  }
  target.replaceChildren(...panels);
}
