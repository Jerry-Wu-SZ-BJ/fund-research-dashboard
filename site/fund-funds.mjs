const dash = "—";
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function format(value, formatter = number) {
  return Number.isFinite(value) ? formatter.format(value) : dash;
}

function svg(tag, attributes, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text != null) node.textContent = text;
  return node;
}

function allocationChart(periods) {
  const holder = element("div");
  const available = periods.filter(period => Number.isFinite(period.weight));
  const latest = periods.at(-1);
  const status = element("p", "fund-disclosure-note");
  const read = i => {
    const period = periods[i];
    status.textContent = `${period.reportDate} · 基金投资占净值 ${format(period.weight, percent)} · 基金投资市值 ${format(period.amount)} 元`;
  };
  if (!available.length) {
    holder.append(element("p", "empty", "当前版本暂无可绘图的基金投资仓位披露。"));
    return holder;
  }
  if (periods.length === 1) {
    read(0);
    holder.append(status);
    return holder;
  }
  const width = 960, height = 225;
  const left = 57, right = width - 48, top = 12, bottom = height - 30;
  const maxWeight = Math.max(.01, ...available.map(period => period.weight));
  const scale = 10 ** Math.floor(Math.log10(maxWeight / 4));
  const step = Math.ceil(maxWeight / (4 * scale)) * scale;
  const times = periods.map(period => Date.parse(period.reportDate));
  const span = times.at(-1) - times[0];
  const x = i => left + (right - left) * (times[i] - times[0]) / span;
  const y = value => bottom - (bottom - top) * value / (4 * step);
  const chart = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", role: "slider", tabindex: 0,
    "aria-label": "基金投资占净值，可用左右键逐期查看", "aria-valuemin": 1, "aria-valuemax": periods.length });
  for (let i = 0; i <= 4; i++) {
    chart.append(svg("line", { x1: left, y1: y(i * step), x2: right, y2: y(i * step), stroke: "var(--line-strong)" }),
      svg("text", { x: left - 7, y: y(i * step) + 4, "text-anchor": "end", fill: "var(--muted)", "font-size": 12 }, format(i * step, percent)));
  }
  for (const i of new Set([0, Math.round((periods.length - 1) / 3), Math.round(2 * (periods.length - 1) / 3), periods.length - 1])) {
    chart.append(svg("text", { x: x(i), y: height - 9, "text-anchor": "middle", fill: "var(--muted)", "font-size": 12 }, periods[i].reportDate));
  }
  let previous = false;
  const segments = [];
  for (const [i, period] of periods.entries()) {
    if (Number.isFinite(period.weight)) {
      const adjacent = previous && times[i] - times[i - 1] <= 93 * 86400000;
      segments.push(`${adjacent ? "L" : "M"}${x(i)} ${y(period.weight)}`);
      const dot = svg("circle", { cx: x(i), cy: y(period.weight), r: 2.5, fill: "var(--gold)" });
      dot.append(svg("title", {}, `${period.reportDate} · ${format(period.weight, percent)}`));
      chart.append(dot);
    }
    previous = Number.isFinite(period.weight);
  }
  chart.append(svg("path", { d: segments.join(" "), stroke: "var(--gold)", fill: "none", "stroke-width": 2.5 }));
  const guide = svg("line", { y1: top, y2: bottom, stroke: "var(--muted)", "stroke-dasharray": "3 4", "pointer-events": "none" });
  chart.append(guide);
  let index = periods.length - 1;
  function show(i, active) {
    index = Math.max(0, Math.min(periods.length - 1, i));
    guide.setAttribute("x1", x(index));
    guide.setAttribute("x2", x(index));
    guide.setAttribute("visibility", active ? "visible" : "hidden");
    chart.setAttribute("aria-valuenow", index + 1);
    read(index);
    chart.setAttribute("aria-valuetext", status.textContent);
  }
  const pointer = event => {
    const matrix = chart.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const closest = times.reduce((pick, _, i) => Math.abs(x(i) - point.x) < Math.abs(x(pick) - point.x) ? i : pick, 0);
    show(closest, true);
  };
  chart.addEventListener("pointermove", pointer);
  chart.addEventListener("pointerleave", () => show(periods.length - 1, false));
  chart.addEventListener("keydown", event => {
    const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: periods.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    show(target, true);
  });
  show(periods.length - 1, false);
  holder.append(chart, status);
  const source = [latest.source, latest.announcementDate ? `公告 ${latest.announcementDate}` : null,
    latest.observedAsOf ? `入库 ${latest.observedAsOf}` : null].filter(Boolean).join(" · ");
  if (source) holder.append(element("p", "fund-disclosure-note", `最新仓位报告期 ${latest.reportDate} · ${source}`));
  return holder;
}

function holdingsTable(entries) {
  const container = element("div", "table-scroll");
  container.tabIndex = 0;
  container.setAttribute("aria-label", "持有基金和 ETF 明细表，可横向滚动");
  const table = element("table", "research-table fund-holdings-table");
  const head = element("thead"), header = element("tr");
  for (const field of ["基金代码", "基金名称", "持有份额（份）", "公允价值（元）", "占基金净值", "被持有基金管理人", "运作方式", "关联方管理"]) {
    const cell = element("th", null, field);
    cell.scope = "col";
    header.append(cell);
  }
  head.append(header);
  const body = element("tbody");
  for (const entry of entries) {
    const row = element("tr");
    const code = element("td", null, entry.code || dash);
    const name = element("td");
    if (/^\d{6}\.(OF|SH|SZ)$/.test(entry.code)) {
      const link = element("a", null, entry.name || entry.code);
      link.href = `./fund.html?code=${encodeURIComponent(entry.code)}`;
      name.append(link);
    } else name.textContent = entry.name || dash;
    row.append(code, name);
    for (const text of [format(entry.quantity), format(entry.amount), format(entry.weight, percent),
      entry.manager || dash, entry.method ?? dash, entry.relatedParty ?? dash]) row.append(element("td", null, text));
    body.append(row);
  }
  table.append(head, body);
  container.append(table);
  return container;
}

export function fundInvestmentsPanel(data) {
  const allocation = data?.allocation || [];
  const reports = data?.reports || [];
  const result = element("div", "fund-study-grid fund-study-wide");
  const trend = element("article", "panel fund-study-card fund-study-wide");
  trend.append(element("h3", null, "基金投资仓位"), element("p", "fund-disclosure-note", "基金投资市值占报告期末基金净资产"),
    allocationChart(allocation));
  const details = element("article", "panel fund-study-card fund-study-wide");
  const caption = element("p", "fund-disclosure-note");
  const label = element("label", "fund-industry-filter", "明细报告期");
  const select = element("select");
  const output = element("div");
  output.setAttribute("aria-live", "polite");
  const byReport = new Map(reports.map(item => [item.reportDate, item]));
  const byAllocation = new Map(allocation.map(item => [item.reportDate, item]));
  const dates = [...new Set([...byReport.keys(), allocation.at(-1)?.reportDate].filter(Boolean))].sort();
  for (const date of dates) {
    const entries = byReport.get(date)?.rows || [];
    const option = element("option", null, `${date}（${entries.length} 项）`);
    option.value = date;
    select.append(option);
  }
  if (!dates.length) select.append(element("option", null, "暂无报告期"));
  select.disabled = !dates.length;
  if (dates.length) select.value = reports.at(-1)?.reportDate || dates.at(-1);
  function render() {
    const report = byReport.get(select.value);
    const holdings = report?.rows || [];
    const aggregate = byAllocation.get(select.value)?.amount;
    const amounts = holdings.map(entry => entry.amount).filter(Number.isFinite);
    const sum = amounts.reduce((total, amount) => total + amount, 0);
    const cover = Number.isFinite(aggregate) && aggregate > 0 && amounts.length === holdings.length && amounts.length ? sum / aggregate : null;
    caption.textContent = `全部明细 ${holdings.length} 项 · 金额覆盖 ${format(cover, percent)}`;
    output.replaceChildren();
    if (!holdings.length) {
      output.append(element("p", "empty", "这个报告期暂无可核的持有基金及 ETF 明细。"));
      if (Number.isFinite(aggregate)) output.append(element("p", "fund-disclosure-note", `该期基金投资汇总 ${format(aggregate)} 元。`));
      return;
    }
    const provenance = [report.source, report.announcementDate ? `公告 ${report.announcementDate}` : null,
      report.observedAsOf ? `入库 ${report.observedAsOf}` : null].filter(Boolean).join(" · ");
    output.append(holdingsTable(holdings), element("p", "fund-disclosure-note",
      `${report.reportDate} · ${provenance} · 明细金额合计 ${amounts.length ? format(sum) : dash} 元 · 同期基金投资汇总 ${format(aggregate)} 元。运作方式和关联方标记以对应定期报告披露为准。`));
  }
  select.addEventListener("change", render);
  label.append(select);
  details.append(element("h3", null, "持有基金／ETF明细"), caption, label, output);
  result.append(trend, details);
  render();
  return result;
}
