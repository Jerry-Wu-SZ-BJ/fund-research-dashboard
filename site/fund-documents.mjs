const reportTypes = [
  ["", "全部定期报告"], ["half", "半年报 / 中期报告"], ["annual", "年度报告"], ["quarter", "季度报告"],
];
const digits = "零一二三四五六七八九";
const previewRows = 10;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function searchable(value) {
  return String(value || "").normalize("NFKC").replace(/\s/g, "").toLowerCase()
    .replace(/(?<![\d零〇○一二三四五六七八九])[\d零〇○一二三四五六七八九]{4}(?![\d零〇○一二三四五六七八九])/g,
      year => [...year].map(character => /[〇○]/.test(character) ? "0"
        : digits.includes(character) ? String(digits.indexOf(character)) : character).join(""))
    .replace(/中期报告|半年度报告|半年报/g, "半年报");
}

function reportRow(data) {
  const title = searchable(data.title);
  const kind = /半年报/.test(title) ? "half" : /年度报告|年报/.test(title) ? "annual" : /季度报告|季报/.test(title) ? "quarter" : "";
  const year = data.reportDate?.slice(0, 4) || title.match(/(?:19|20)\d{2}(?=年|半年报|季报)/g)?.at(-1) || "";
  return { ...data, kind, year, search: searchable(`${data.title} ${data.announcementDate}`) };
}

function pdfLink(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.origin !== "https://pdf.dfcfw.com" || !/^\/pdf\/H2_AN\d+_\d+\.pdf$/i.test(url.pathname)) return null;
  const link = element("a", "button fund-document-link", "查看PDF原文");
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function table(rows, includeHeaders) {
  const scroll = element("div", "table-scroll fund-document-scroll");
  const grid = element("table", "research-table fund-document-table");
  grid.setAttribute("aria-label", "公告原文");
  const columns = element("colgroup");
  for (const name of ["date", "title", "source"]) columns.append(element("col", `fund-document-${name}`));
  grid.append(columns);
  const heading = grid.createTHead();
  if (!includeHeaders) heading.className = "fund-document-repeat-heading";
  const headers = heading.insertRow();
  for (const title of ["公告日期", "报告", "原文"]) {
    const header = element("th", null, title);
    header.scope = "col";
    headers.append(header);
  }
  const body = grid.createTBody();
  for (const report of rows) {
    const row = body.insertRow();
    const source = element("td");
    source.append(pdfLink(report.url) || document.createTextNode("链接待核验"));
    row.append(element("td", null, report.announcementDate || "—"), element("td", null, report.title), source);
  }
  scroll.append(grid);
  return scroll;
}

function selectControl(label, options, requested) {
  const control = element("label", null, label);
  const select = element("select");
  select.setAttribute("aria-label", label);
  for (const [value, name] of options) {
    const option = element("option", null, name);
    option.value = value;
    select.append(option);
  }
  if (options.some(([value]) => value === requested)) select.value = requested;
  control.append(select);
  return { control, select };
}

export function announcementsPanel(documents) {
  const root = element("div", "fund-study-wide fund-document-browser");
  const panel = element("article", "panel fund-document-panel");
  const rows = (Array.isArray(documents) ? documents : []).map(reportRow)
    .sort((first, second) => (second.announcementDate || "").localeCompare(first.announcementDate || ""));
  const years = [...new Set(rows.map(row => row.year).filter(Boolean))].sort().reverse();
  const params = new URLSearchParams(location.search);
  const types = selectControl("报告类型", reportTypes, params.get("docType"));
  const dates = selectControl("报告年度", [["", "全部年度"], ...years.map(year => [year, year])], params.get("docYear"));
  const queryLabel = element("label", "fund-document-search", "搜索");
  const query = element("input");
  query.type = "search";
  query.placeholder = "半年报、2025、报告关键词";
  query.setAttribute("aria-label", "搜索公告");
  query.value = params.get("docQuery") || "";
  queryLabel.append(query);
  const controls = element("div", "fund-document-controls");
  controls.append(types.control, dates.control, queryLabel);
  const results = element("div");
  panel.append(controls, results, element("p", "fund-disclosure-note",
    "可按报告标题、公告日期查询。报告年度按报告所属会计年度确定。索引可能不完整。原文链接失效时，可到基金管理人网站核验。"));
  root.append(panel);

  function draw() {
    const keyword = searchable(query.value).replace(/^((?:19|20)\d{2}年?)?(?:中期|半年度|半年)$/, "$1半年报");
    const matching = rows.filter(row => (!types.select.value || row.kind === types.select.value)
      && (!dates.select.value || row.year === dates.select.value) && row.search.includes(keyword));
    const count = element("p", "fund-document-count", `找到 ${matching.length} 份 · 本基金已索引 ${rows.length} 份`);
    count.setAttribute("aria-live", "polite");
    results.replaceChildren(count);
    if (!matching.length) {
      results.append(element("p", "empty", "当前索引没有匹配结果。可清空年份或关键词。"));
      return;
    }
    results.append(table(matching.slice(0, previewRows), true));
    if (matching.length > previewRows) {
      const fold = element("details", "fund-document-more");
      const summary = element("summary");
      summary.append(element("span", "fund-document-closed", `已显示 ${previewRows} / ${matching.length} 行 · 展开其余 ${matching.length - previewRows} 行`),
        element("span", "fund-document-open", `已显示全部 ${matching.length} 行 · 收起为 ${previewRows} 行`));
      fold.append(summary, table(matching.slice(previewRows), false));
      results.append(fold);
    }
  }

  function update() {
    const url = new URL(location.href);
    for (const [key, value] of [["docType", types.select.value], ["docYear", dates.select.value], ["docQuery", query.value.trim()]]) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(null, "", url);
    draw();
  }

  types.select.addEventListener("change", update);
  dates.select.addEventListener("change", update);
  query.addEventListener("input", update);
  draw();
  return root;
}
