import { loadProfile, loadSnapshot, queryFunds } from "./data.mjs";
import { validDate } from "./workspace.mjs";

const el = (tag, content) => {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = String(content);
  return node;
};
const byId = id => document.getElementById(id);
const colors = ["#436477", "#966120", "#755381", "#347466"];
const periods = ["3", "6", "12", "36", "all"];
const minimumCorrelationReturns = 12;
const percent = value => Number.isFinite(value) ? `${(100 * value).toFixed(2)}%` : "—";
const signedPct = value => Number.isFinite(value) && value > 0 ? `+${percent(value)}` : percent(value);

function canonicalCodes(value) {
  return [...new Set(value.trim().toUpperCase().split(/[,，;；\s]+/).filter(Boolean)
    .map(code => /^\d{6}$/.test(code) ? `${code}.OF` : code))];
}

export function profilePoints(profile) {
  const daily = profile.navDaily || profile.tracking?.nav;
  const date = daily?.from && Date.parse(`${daily.from}T00:00:00Z`);
  let points;
  if (Array.isArray(daily)) points = daily;
  else if (Number.isFinite(date) && daily.offsets?.length === daily.values?.length && daily.offsets?.length) {
    points = daily.offsets.map((offset, index) => ({date: new Date(date + offset * 86400000).toISOString().slice(0, 10), value: daily.values[index]}));
  } else points = profile.nav || [];
  return {points: points.filter(point => validDate(point.date) && Number.isFinite(point.value) && point.value > 0)
    .sort((a, b) => a.date.localeCompare(b.date)), daily: points !== profile.nav && Boolean(daily)};
}

export function comparisonDates(items, period, cutoff) {
  const latest = [cutoff, ...items.map(item => item.points.at(-1)?.date)].filter(Boolean).sort()[0];
  if (!latest || items.some(item => !item.points.length)) return [];
  const lower = new Date(`${latest}T00:00:00Z`);
  if (period !== "all") {
    lower.setUTCDate(1);
    lower.setUTCMonth(lower.getUTCMonth() - Number(period));
    const lastDay = new Date(Date.UTC(lower.getUTCFullYear(), lower.getUTCMonth() + 1, 0)).getUTCDate();
    lower.setUTCDate(Math.min(Number(latest.slice(-2)), lastDay));
  }
  const first = period === "all" ? "" : lower.toISOString().slice(0, 10);
  const peers = items.slice(1).map(item => new Set(item.points.map(point => point.date)));
  return items[0].points.map(point => point.date).filter(day => day >= first && day <= latest && peers.every(set => set.has(day)));
}

export function navWindow(points, from, to) {
  const rows = points.filter(point => point.date >= from && point.date <= to);
  let high = rows[0], peakDate, troughDate, drawdown = 0;
  for (const point of rows) {
    if (point.value > high.value) high = point;
    const loss = point.value / high.value - 1;
    if (loss < drawdown) {
      drawdown = loss;
      peakDate = high.date;
      troughDate = point.date;
    }
  }
  return {rows, gain: rows.length ? rows.at(-1).value / rows[0].value - 1 : null, drawdown, peakDate, troughDate};
}

export function pairedCorrelation(first, second) {
  const returns = rows => new Map(rows.slice(1).map((point, i) => [`${rows[i].date}:${point.date}`, point.value / rows[i].value - 1]));
  const peer = returns(second);
  const pair = [...returns(first)].filter(([key]) => peer.has(key)).map(([key, value]) => [value, peer.get(key)]);
  const n = pair.length;
  if (n < minimumCorrelationReturns) return {n, reason: n ? "样本不足" : "无配对收益"};
  const mean = i => pair.reduce((sum, row) => sum + row[i], 0) / n;
  const cx = mean(0), cy = mean(1);
  let covariance = 0, spreadX = 0, spreadY = 0;
  for (const [x, y] of pair) {
    covariance += (x - cx) * (y - cy);
    spreadX += (x - cx) ** 2;
    spreadY += (y - cy) ** 2;
  }
  const denominator = Math.sqrt(spreadX * spreadY);
  return denominator > 0 ? {n, value: Math.max(-1, Math.min(1, covariance / denominator))} : {n, reason: "无变化"};
}

function table(title, headings, rows) {
  const wrap = el("div");
  wrap.className = "table-scroll";
  wrap.tabIndex = 0;
  wrap.setAttribute("aria-label", title);
  const table = el("table");
  table.className = "research-table comparison-table";
  table.setAttribute("aria-label", title);
  const heading = table.createTHead().insertRow();
  for (const text of headings) {
    const header = el("th", text);
    header.scope = "col";
    heading.append(header);
  }
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const [index, item] of values.entries()) {
      const cell = el(index ? "td" : "th");
      if (!index) cell.scope = "row";
      cell.append(Array.isArray(item) ? document.createTextNode(item[0]) : item instanceof Node ? item : document.createTextNode(item));
      if (Array.isArray(item) && item[1]) cell.append(el("small", item[1]));
      row.append(cell);
    }
  }
  wrap.append(table);
  return wrap;
}

function card(title) {
  const panel = el("article");
  panel.className = "panel";
  panel.append(el("h3", title));
  return panel;
}

function note(text) {
  const paragraph = el("p", text);
  paragraph.className = "comparison-note";
  return paragraph;
}

function disclosurePanel(items, cutoff) {
  const panel = card("持仓与杠杆披露");
  const tableRows = items.map(({fund, disclosure: d}) => {
    const announced = d?.announcementDate || d?.assetAnnouncementDate;
    const assets = !cutoff || validDate(announced) && announced <= cutoff ? d : null;
    const durationDate = d?.disclosedDurationAnnouncementDate;
    const duration = !cutoff || validDate(durationDate) && durationDate <= cutoff ? d : null;
    const measure = (n, unit) => Number.isFinite(n) ? `${n.toFixed(2)} ${unit}` : "—";
    return [fund.name || fund.code, [assets?.asOf || "—", `公告 ${assets ? announced || "—" : "—"}`],
      percent(assets?.stockWeight), percent(assets?.convertibleWeight), measure(assets?.leverage, "倍"),
      [measure(duration?.disclosedDuration, "年"), duration?.disclosedDurationDate || (cutoff ? "截至该日无已核实公告" : "—")]];
  });
  panel.append(note(`${cutoff ? `截至 ${cutoff} 已知的披露。` : "最近公开披露。"}股票和转债占基金净资产。配置和久期分别标明报告期。滑动净值区间只改变收益和回撤。`),
    table("持仓与杠杆披露", ["基金", "资产报告期", "股票", "转债", "杠杆", "披露久期"], tableRows));
  return panel;
}

function svgNode(tag, attributes = {}, text = "") {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

function comparisonChart(series, days) {
  const wrap = el("div");
  wrap.className = "comparison-plot";
  const legend = el("div");
  legend.className = "comparison-chart-legend";
  for (const [index, item] of series.entries()) {
    const label = el("span");
    const key = el("i");
    key.style.backgroundColor = colors[index];
    label.append(key, item.fund.name || item.fund.code);
    legend.append(label);
  }
  const svg = svgNode("svg", {viewBox: "0 0 1000 330", preserveAspectRatio: "none", tabindex: "0", role: "img",
    "aria-label": "同区间净值表现，按左右方向键查看日期"});
  const hover = el("p");
  hover.className = "comparison-chart-hover";
  hover.setAttribute("aria-live", "polite");
  const normalized = series.map(item => new Map(item.rows.map(point => [point.date, point.value / item.rows[0].value - 1])));
  const values = normalized.flatMap(points => [...points.values()]);
  const minimum = Math.min(...values, -.001), maximum = Math.max(...values, .001);
  const x1 = 62, x2 = 977, y1 = 15, y2 = 295;
  const time = day => Date.parse(day);
  const tStart = time(days[0]), tSpan = time(days.at(-1)) - tStart;
  const x = day => x1 + (time(day) - tStart) / tSpan * (x2 - x1);
  const y = value => y2 - (value - minimum) / (maximum - minimum) * (y2 - y1);
  for (let i = 0; i < 5; i++) {
    const value = minimum + (maximum - minimum) * i / 4;
    svg.append(svgNode("line", {x1, x2, y1: y(value), y2: y(value), class: "gridline"}),
      svgNode("text", {x: x1 - 8, y: y(value) + 4, "text-anchor": "end"}, percent(value)));
  }
  const n = days.length;
  const ticks = [...new Set([0, Math.floor((n - 1) / 3), Math.floor((n - 1) * 2 / 3), n - 1])];
  for (const index of ticks) {
    svg.append(svgNode("text", {x: x(days[index]), y: 320, "text-anchor": index === 0 ? "start" : index === n - 1 ? "end" : "middle"}, days[index]));
  }
  normalized.forEach((points, index) => {
    const line = svgNode("polyline", {points: [...points].map(([day, value]) => `${x(day)},${y(value)}`).join(" "),
      fill: "none", stroke: colors[index], "stroke-width": "2", "vector-effect": "non-scaling-stroke"});
    if (index % 2) line.setAttribute("stroke-dasharray", "7 4");
    svg.append(line);
  });
  const marker = svgNode("line", {y1, y2, stroke: "#817a70", "stroke-dasharray": "4 4"});
  svg.append(marker);
  let cursor = n - 1;
  const move = index => {
    cursor = Math.min(n - 1, Math.max(0, index));
    const day = days[cursor];
    marker.setAttribute("x1", x(day));
    marker.setAttribute("x2", x(day));
    hover.textContent = `${day} · ${series.map((item, i) => `${item.fund.name || item.fund.code} ${signedPct(normalized[i].get(day))}`).join(" · ")}`;
  };
  svg.addEventListener("pointermove", event => {
    const rect = svg.getBoundingClientRect();
    const at = (event.clientX - rect.left) / Math.max(1, rect.width) * 1000;
    move(days.reduce((best, day, index) => Math.abs(x(day) - at) < Math.abs(x(days[best]) - at) ? index : best, 0));
  });
  svg.addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    move(event.key === "Home" ? 0 : event.key === "End" ? n - 1 : cursor + (event.key === "ArrowLeft" ? -1 : 1));
  });
  move(cursor);
  wrap.append(legend, svg, hover);
  return wrap;
}

function dateControl(text, label, minimum, maximum) {
  const control = el("label", text);
  const input = el("input");
  input.type = "date";
  input.min = minimum;
  input.max = maximum;
  input.setAttribute("aria-label", label);
  control.append(input);
  return [control, input];
}

function mountResult(result, items, days, parameters, returnPath, cutoff, selected) {
  const windowCard = card("区间结果");
  const windowLabel = el("p");
  const metrics = el("div");
  windowCard.append(windowLabel);
  if (new Set(items.map(item => item.fund.category)).size > 1) windowCard.append(note("所选基金分类不同。比较收益和回撤时，请同时核对各自的投资范围。"));
  windowCard.append(metrics, note("两端采用共同净值日。收益及最大回撤使用区间内各自可得复权净值。峰谷为最大回撤对应的高点和低点。"));
  const chartCard = card("同区间净值表现");
  const controls = el("div");
  controls.className = "comparison-range-fields";
  const limit = days.length - 1;
  const [startLabel, startDate] = dateControl("起始", "净值区间起始日期", days[0], days[limit]);
  const [endLabel, endDate] = dateControl("结束", "净值区间结束日期", days[0], days[limit]);
  const reset = el("button", "全部区间");
  reset.type = "button";
  reset.className = "button";
  controls.append(startLabel, el("span", "—"), endLabel, reset);
  const chart = el("div"), status = note("");
  status.hidden = true;
  status.setAttribute("role", "status");
  const range = el("div");
  range.className = "comparison-range-control";
  range.setAttribute("aria-label", "净值图缩放区间");
  const track = el("div"), handle = el("span");
  track.className = "comparison-range-track";
  track.append(handle);
  const sliders = ["比较区间起点", "比较区间终点"].map(text => {
    const slider = el("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = String(limit);
    slider.step = "1";
    slider.setAttribute("aria-label", text);
    return slider;
  });
  const labels = el("div"), rangeStart = el("span"), rangeEnd = el("span");
  labels.className = "comparison-range-labels";
  labels.append(rangeStart, el("small", "拖动横条中段可平移，拖动两端可缩放"), rangeEnd);
  range.append(track, ...sliders, labels);
  chartCard.append(controls, status, chart, range);
  const corrCard = card("收益相关性"), corr = el("div");
  corrCard.append(corr, note(`只配对起止日期均相同的相邻净值收益区间。至少有 ${minimumCorrelationReturns} 个有效配对收益才显示相关性，n 为实际样本数。`));
  result.replaceChildren(windowCard, chartCard, disclosurePanel(items, cutoff), corrCard);
  let left = parameters.get("compareStart") ? days.findIndex(day => day >= parameters.get("compareStart")) : 0;
  let right = parameters.get("compareEnd") ? days.findLastIndex(day => day <= parameters.get("compareEnd")) : limit;
  if (left < 0 || right <= left) [left, right] = [0, limit];
  let repaint = 0;

  function render(save = false) {
    const from = days[left], to = days[right];
    const series = items.map(item => ({...item, ...navWindow(item.points, from, to)}));
    windowLabel.textContent = `${from}—${to} · ${right - left + 1} 个共同净值日${cutoff ? ` · 净值截止 ${cutoff}` : ""}${items.some(item => !item.daily) ? " · 含周末净值序列" : ""}`;
    metrics.replaceChildren(table("区间结果", ["基金", "区间收益", "最大回撤", "回撤峰谷日期", "有效净值日"], series.map(item => {
      const link = el("a", item.fund.name || item.fund.code);
      const query = new URLSearchParams({code: item.fund.code, list: returnPath});
      if (cutoff) query.set("navDate", cutoff);
      link.href = `./fund.html?${query}`;
      link.append(el("small", `${item.fund.code} · ${item.fund.category || "分类待核"}`));
      return [link, signedPct(item.gain), signedPct(item.drawdown), item.peakDate ? `${item.peakDate} → ${item.troughDate}` : "区间内无回撤", item.rows.length];
    })));
    chart.replaceChildren(comparisonChart(series, days.slice(left, right + 1)));
    corr.replaceChildren(table("收益相关性", ["基金", ...series.map(item => item.fund.name || item.fund.code)], series.map(item =>
      [item.fund.name || item.fund.code, ...series.map(peer => {
        const detail = pairedCorrelation(item.rows, peer.rows);
        return [detail.value?.toFixed(3) ?? detail.reason, `n=${detail.n}`];
      })])));
    if (save) {
      const url = new URL(location.href);
      for (const [key, value] of Object.entries({...selected, compareStart: from, compareEnd: to})) url.searchParams.set(key, value);
      history.replaceState(null, "", url);
    }
  }
  function update(first, last, message = "", save = false) {
    left = first;
    right = last;
    startDate.value = rangeStart.textContent = days[left];
    endDate.value = rangeEnd.textContent = days[right];
    for (const [index, value] of [left, right].entries()) {
      sliders[index].value = value;
      sliders[index].setAttribute("aria-valuetext", days[value]);
    }
    range.style.setProperty("--range-start", `${100 * left / limit}%`);
    range.style.setProperty("--range-end", `${100 * right / limit}%`);
    status.textContent = message;
    status.hidden = !message;
    cancelAnimationFrame(repaint);
    if (save) render(true);
    else repaint = requestAnimationFrame(() => render());
  }
  const dateChanged = () => {
    const from = days.findIndex(day => day >= startDate.value);
    const to = days.findLastIndex(day => day <= endDate.value);
    if (!startDate.value || !endDate.value || !startDate.validity.valid || !endDate.validity.valid || from < 0 || to <= from) {
      update(left, right, "请选择范围内至少两个不同的共同净值日，已保留上次区间。");
      return;
    }
    const adjusted = days[from] !== startDate.value || days[to] !== endDate.value ? `已对齐到共同净值日 ${days[from]} 至 ${days[to]}。` : "";
    update(from, to, adjusted, true);
  };
  startDate.addEventListener("change", dateChanged);
  endDate.addEventListener("change", dateChanged);
  sliders[0].addEventListener("input", () => update(Math.min(Number(sliders[0].value), right - 1), right));
  sliders[1].addEventListener("input", () => update(left, Math.max(Number(sliders[1].value), left + 1)));
  for (const slider of sliders) slider.addEventListener("change", () => update(left, right, "", true));
  reset.addEventListener("click", () => update(0, limit, "", true));
  handle.addEventListener("pointerdown", event => {
    const initial = left, width = Math.max(1, track.getBoundingClientRect().width), span = right - left;
    handle.setPointerCapture(event.pointerId);
    const move = pointer => {
      const first = Math.max(0, Math.min(limit - span, initial + Math.round((pointer.clientX - event.clientX) * limit / width)));
      update(first, first + span);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", () => {
      handle.removeEventListener("pointermove", move);
      update(left, right, "", true);
    }, {once: true});
  });
  update(left, right, "", true);
}

function listPath(query) {
  const base = new URL("./index.html", location.href);
  const raw = query.get("list") || "";
  if (raw && !raw.startsWith("./") && /^\w[\w-]*=/.test(raw)) base.search = raw;
  else if (raw && !raw.startsWith("//")) {
    try {
      const candidate = new URL(raw, base);
      if (candidate.origin === base.origin && candidate.pathname === base.pathname) base.search = candidate.search;
    } catch { /* Use the local list when a supplied route is invalid. */ }
  }
  base.searchParams.set("returnTo", "samples");
  base.hash = "samples";
  return `./index.html${base.search}${base.hash}`;
}

function setup() {
  const parameters = new URLSearchParams(location.search);
  const returnPath = listPath(parameters);
  const cutoff = validDate(parameters.get("navDate")) ? parameters.get("navDate") : null;
  byId("comparison-return").href = returnPath;
  const codes = byId("compare-codes"), mode = byId("compare-mode"), period = byId("compare-period");
  const status = byId("compare-status"), result = byId("comparison-result"), run = byId("compare-run");
  codes.value = parameters.get("codes") || "";
  mode.value = parameters.get("mode") === "history" ? "history" : "current";
  const configured = parameters.get("comparePeriod");
  if (periods.includes(configured)) period.value = configured;
  let data, current, currentSelection, token = 0;
  const draw = (items, selection, state) => {
    const days = comparisonDates(items, period.value, cutoff);
    if (days.length < 2) {
      status.textContent = "所选基金在该区间没有足够的共同净值日期。";
      return false;
    }
    mountResult(result, items, days, state, returnPath, cutoff, {...selection, comparePeriod: period.value});
    return true;
  };
  const submit = async event => {
    event?.preventDefault();
    const request = ++token;
    run.disabled = false;
    const requested = canonicalCodes(codes.value);
    if (requested.length < 2 || requested.length > 4 || requested.some(code => !/^\d{6}\.(OF|SH|SZ)$/.test(code))) {
      status.textContent = "请输入 2—4 个基金代码，以空格或逗号分隔。";
      return;
    }
    const scope = mode.value;
    run.disabled = true;
    status.textContent = "正在读取净值…";
    try {
      data ||= await loadSnapshot(AbortSignal.timeout(30000), { includeTable: false });
      const rows = await Promise.all(requested.map(async code => {
        if (data.apiUrl) return (await queryFunds(data, {code})).rows[0];
        const exact = data.funds.rows.find(row => row.code === code);
        return exact || data.funds.rows.find(row => row.code.slice(0, 6) === code.slice(0, 6));
      }));
      if (rows.some(row => !row || !data.apiUrl && !row.profile)) throw new Error("所选份额的净值资料尚未就绪。");
      if (scope !== "history" && rows.some(row => row.active === false)) throw new Error("所选基金含历史资料，请切换为历史资料对比。");
      const unique = rows.filter((row, index) => !rows.slice(0, index).some(other => (other.product || other.code) === (row.product || row.code)));
      if (unique.length < 2) throw new Error("所选份额属于同一组合，请再选一只不同组合的基金。");
      const items = await Promise.all(unique.map(async fund => ({fund,
        disclosure: data.marketContext?.disclosures?.[fund.code],
        ...profilePoints(await loadProfile(data, fund.profile, fund.code))})));
      if (request !== token) return;
      const selection = {codes: unique.map(row => row.code).join(","), mode: scope};
      const unchanged = !currentSelection || currentSelection.codes === selection.codes && currentSelection.mode === scope;
      if (!draw(items, selection, unchanged ? new URLSearchParams(location.search) : new URLSearchParams())) return;
      current = items;
      currentSelection = selection;
      status.textContent = `已选 ${unique.map(row => `${row.name || row.code}（${row.code}）`).join("、")} · ${scope === "history" ? "历史资料对比" : "当前基金对比"}`;
    } catch (error) {
      if (request === token) status.textContent = error.message || "基金资料读取失败。";
    } finally {
      if (request === token) run.disabled = false;
    }
  };
  byId("compare-controls").addEventListener("submit", submit);
  mode.addEventListener("change", submit);
  period.addEventListener("change", () => { if (current) draw(current, currentSelection, new URLSearchParams()); });
  if (codes.value) void submit();
  else status.textContent = "在基金列表勾选 2—4 只基金，或在这里输入代码。";
}

if (typeof document !== "undefined" && document.getElementById("compare-controls")) setup();
