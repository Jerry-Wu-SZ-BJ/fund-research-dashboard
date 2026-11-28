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

function dataTable(headers, rows, label) {
  const container = element("div", "table-scroll");
  container.tabIndex = 0;
  container.setAttribute("aria-label", label);
  const table = element("table", "research-table fund-holdings-table");
  const head = element("thead"), header = element("tr");
  for (const field of headers) {
    const cell = element("th", null, field);
    cell.scope = "col";
    header.append(cell);
  }
  head.append(header);
  const body = element("tbody");
  for (const entry of rows) {
    const row = element("tr");
    for (const value of entry) {
      const cell = element("td");
      cell.append(value ?? dash);
      row.append(cell);
    }
    body.append(row);
  }
  table.append(head, body);
  container.append(table);
  return container;
}

function holdingsTable(entries) {
  const headers = ["基金代码", "名称", "持有份额（份）", "公允价值（元）", "占净资产", "管理人", "运作方式", "关联方基金"];
  const rows = entries.map(entry => {
    let name = entry.name || dash;
    if (/^\d{6}\.(OF|SH|SZ)$/.test(entry.code)) {
      const link = element("a", null, entry.name || entry.code);
      link.href = `./fund.html?code=${encodeURIComponent(entry.code)}`;
      name = link;
    }
    const relatedParty = entry.relatedParty === true ? "是" : entry.relatedParty === false ? "否" : entry.relatedParty;
    return [entry.code, name, format(entry.quantity), format(entry.amount), format(entry.weight, percent),
      entry.manager, entry.method, relatedParty];
  });
  return dataTable(headers, rows, "持有基金和 ETF 明细表，可横向滚动");
}

export function fundInvestmentsPanel(data, { documents = [] } = {}) {
  const allocation = data?.allocation || [];
  const reports = data?.reports || [];
  const result = element("div", "fund-specialist-stack fund-study-wide");
  const trend = element("article", "panel fund-study-card fund-study-wide fund-disclosed-card");
  const headings = ["报告期", "基金投资金额（元）", "占总资产", "占净资产"];
  const assetCells = item => [item.reportDate, format(item.amount), format(item.totalAssetWeight, percent), format(item.weight, percent)];
  trend.append(element("h3", null, "基金投资仓位"));
  if (allocation.length) {
    const history = element("details", "fund-study-fold");
    history.append(element("summary", null, "基金投资历史"), dataTable(headings,
      [...allocation].reverse().map(assetCells), "基金投资历史"));
    trend.append(dataTable(["最新资产报告期", ...headings.slice(1)], [assetCells(allocation.at(-1))], "最新基金投资仓位"),
      allocationChart(allocation), history);
  } else trend.append(element("p", "empty", "暂无可核对的基金投资资产表。"));
  const details = element("article", "panel fund-study-card fund-study-wide fund-disclosed-card");
  const title = element("h3", null, "持有基金／ETF明细");
  const caption = element("p", "fund-disclosure-note");
  const label = element("label", "fund-industry-filter", "明细报告期");
  const select = element("select");
  const output = element("div");
  output.setAttribute("aria-live", "polite");
  const byReport = new Map(reports.map(item => [item.reportDate, item]));
  const byAllocation = new Map(allocation.map(item => [item.reportDate, item]));
  const latestAssetDate = allocation.at(-1)?.reportDate;
  const dates = [...new Set([...byReport.keys(), latestAssetDate].filter(Boolean))].sort().reverse();
  for (const date of dates) {
    const entries = byReport.get(date)?.rows || [];
    const option = element("option", null, `${date} · ${entries.length ? "已取得明细" : "仅汇总"}`);
    option.value = date;
    select.append(option);
  }
  if (!dates.length) select.append(element("option", null, "暂无报告期"));
  select.disabled = !dates.length;
  if (dates.length) select.value = dates[0];
  function render() {
    const report = byReport.get(select.value);
    const holdings = report?.rows || [];
    const aggregate = byAllocation.get(select.value)?.amount;
    const amounts = holdings.map(entry => entry.amount).filter(Number.isFinite);
    const sum = amounts.reduce((total, amount) => total + amount, 0);
    const cover = Number.isFinite(aggregate) && aggregate > 0 && amounts.length === holdings.length && amounts.length ? sum / aggregate : null;
    const scope = Number.isFinite(cover) && Math.abs(cover - 1) <= 0.005 ? "全部明细" : "已取得明细";
    title.textContent = "持有基金／ETF明细" + (select.value ?
      holdings.length ? ` · ${scope} ${holdings.length}项 · 金额覆盖 ${format(cover, percent)}` : " · 仅汇总" : "");
    caption.textContent = holdings.length
      ? `${scope} ${holdings.length}项。明细合计 ${amounts.length ? format(sum) : dash} 元 · 同期基金投资总额 ${format(aggregate)} 元。`
      : Number.isFinite(aggregate) ? `基金投资总额 ${format(aggregate)} 元。` : "";
    output.replaceChildren();
    if (select.value && latestAssetDate && select.value < latestAssetDate) output.append(element("p", "fund-disclosure-note",
      `所选明细为 ${select.value}，最新资产期为 ${latestAssetDate}。`));
    if (holdings.length) {
      const provenance = [report.source, report.announcementDate ? `公告 ${report.announcementDate}` : null,
        report.observedAsOf ? `入库 ${report.observedAsOf}` : null].filter(Boolean).join(" · ");
      output.append(holdingsTable(holdings), element("p", "fund-disclosure-note",
        `${report.reportDate} · ${provenance}。运作方式和关联方标记以对应定期报告披露为准。`));
    } else {
      const status = aggregate === 0 ? "本期资产表可核对基金投资为零。" : "本期暂无可核对的逐只基金及 ETF 明细。";
      output.append(element("p", "empty", status));
    }
    const source = documents.find(entry => entry.reportDate === select.value);
    if (source && /^https:\/\/pdf\.dfcfw\.com\/pdf\/H2_AN\d+_\d+\.pdf$/i.test(source.url)) {
      const link = element("a", null, "查看本期原报告");
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      output.append(link);
    }
  }
  select.addEventListener("change", render);
  label.append(select);
  details.append(title);
  if (dates.length) details.append(label);
  details.append(caption, output);
  result.append(trend, details);
  render();
  return result;
}
