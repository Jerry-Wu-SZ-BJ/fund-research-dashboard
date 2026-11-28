function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function sourceLink(report, label, withPage) {
  let url;
  try { url = new URL(report.url); } catch { return null; }
  if (url.origin !== "https://pdf.dfcfw.com" || !/^\/pdf\/H2_AN\d+_\d+\.pdf$/i.test(url.pathname)) return null;
  if (withPage && Number.isInteger(report.page) && report.page > 0) url.hash = `page=${report.page}`;
  const link = element("a", "fund-report-link", label);
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function section(title, caption) {
  const panel = element("article", "panel fund-study-card fund-study-wide fund-report-panel");
  const heading = element("div", "fund-report-heading");
  heading.append(element("h3", null, title), element("span", null, caption));
  panel.append(heading);
  return panel;
}

function reportHeader(report, withPage) {
  const header = element("div", "fund-report-heading");
  const link = sourceLink(report, withPage ? "查看原文对应页 ↗" : "公告 PDF ↗", withPage);
  header.append(element("strong", null, `${report.reportDate} · ${report.kind}`),
    element("span", null, `公告 ${report.announcementDate}`));
  if (link) header.append(link);
  return header;
}

function evidenceTable(evidence) {
  const scroll = element("div", "table-scroll");
  const table = element("table", "research-table fund-report-table");
  const head = table.createTHead().insertRow();
  for (const label of ["报告期", "经理陈述", "数据证据", "研究判断"]) {
    const header = element("th", null, label);
    header.scope = "col";
    head.append(header);
  }
  const body = table.createTBody();
  for (const [period, item] of evidence) {
    const row = body.insertRow();
    for (const value of [period, item.statement, item.evidence, item.result]) row.append(element("td", null, value));
  }
  scroll.append(table);
  return scroll;
}

export function managerPanel(data) {
  if (!data?.documents?.length) return null;
  const timeline = data.timeline || [];
  const panel = element("div", "fund-study-wide fund-report-stack");
  const timelineCard = section("按披露期查看言行证据", "最新一期在前");
  const items = element("div", "fund-report-timeline");
  for (const report of timeline) {
    const item = element("article", "fund-report-period");
    item.append(reportHeader(report, true), element("p", null, `${report.section} · “${report.excerpt}”`));
    const evidence = report.evidence || [];
    if (evidence.length) {
      const list = element("div", "fund-report-evidence");
      for (const row of evidence) {
        const card = element("div");
        card.append(element("strong", null, row.statement), element("p", null, row.evidence), element("em", null, row.result));
        list.append(card);
      }
      item.append(list);
    } else {
      item.append(element("p", "fund-disclosure-note", "该期暂无可用期末仓位核验的方向性陈述。"));
    }
    items.append(item);
  }
  if (!timeline.length) items.append(element("p", "empty", "本地归档暂无已核验的报告正文。定期报告入口见「公告原文」。"));
  timelineCard.append(items);

  const evidence = timeline.flatMap(report => (report.evidence || []).map(item => [report.reportDate, item]));
  const fold = element("details", "panel fund-study-card fund-report-panel");
  fold.append(element("summary", null, `展开全部结构化证据（${evidence.length} 条）`),
    evidence.length ? evidenceTable(evidence) : element("p", "empty", "当前归档暂无可用期末仓位核验的结构化证据。"));

  const commentary = section("最新定期报告原文摘录", "以报告管理人署名为准");
  for (const report of timeline.slice(0, 3)) {
    const quote = element("article", "fund-report-period");
    quote.append(reportHeader(report, true), element("p", null, `${report.section} · “${report.excerpt}”`));
    commentary.append(quote);
  }
  if (!timeline.length) commentary.append(element("p", "empty", "暂无已核验的报告摘录。"));
  panel.append(timelineCard, fold, commentary, element("p", "fund-disclosure-note",
    "方向比较使用相邻可比期末披露的同类资产占基金净资产比例。期内交易和收益归因需另有证据。"));
  return panel;
}

export function announcementsPanel(data) {
  if (!data?.documents?.length) return null;
  const panel = section("定期报告原文", "按基金公告日倒序");
  const control = element("label", "fund-report-filter");
  const select = element("select");
  for (const name of ["全部报告", "季报", "半年报", "年报"]) select.append(element("option", null, name));
  control.append(element("span", null, "报告类型"), select);
  const list = element("div", "fund-report-timeline");
  const draw = () => {
    const reports = data.documents.filter(row => select.value === "全部报告" || row.kind === select.value);
    const rows = reports.map(report => {
      const item = element("article", "fund-report-period");
      item.append(reportHeader(report, false), element("p", null, report.title));
      return item;
    });
    list.replaceChildren(...(rows.length ? rows : [element("p", "empty", "此类型暂无已核验链接。")]));
  };
  select.addEventListener("change", draw);
  panel.append(control, list);
  draw();
  return panel;
}
