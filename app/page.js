"use client";

import { useEffect, useRef, useState } from "react";

const IS_FIELDS = [
  ["revenue", "매출액"], ["cogs", "매출원가"], ["opIncome", "영업이익"],
  ["netIncome", "당기순이익"], ["interestExpense", "이자비용"],
];
const BS_FIELDS = [
  ["totalAssets", "자산총계"], ["totalLiab", "부채총계"], ["equity", "자본총계"],
  ["curAssets", "유동자산"], ["curLiab", "유동부채"], ["inventory", "재고자산"],
];
const CF_FIELDS = [["ocf", "영업활동현금흐름"], ["icf", "투자활동현금흐름"], ["fcf", "재무활동현금흐름"]];
const RATIO_FIELDS = [
  ["grossMargin", "매출총이익률", "pct"], ["opMargin", "영업이익률", "pct"], ["netMargin", "순이익률", "pct"],
  ["roe", "ROE", "pct"], ["roa", "ROA", "pct"], ["assetTurnover", "총자산회전율(회)", "mult"],
  ["debtRatio", "부채비율", "pct"], ["equityRatio", "자기자본비율", "pct"],
  ["currentRatio", "유동비율", "pct"], ["quickRatio", "당좌비율", "pct"], ["interestCoverage", "이자보상배율(배)", "mult"],
];

function fmtNum(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  return Math.round(v).toLocaleString("ko-KR");
}
function fmtPct(v) {
  return v === null || v === undefined ? "–" : `${(v * 100).toFixed(1)}%`;
}
function fmtMult(v) {
  return v === null || v === undefined ? "–" : `${v.toFixed(2)}배`;
}

function CompanySearchField({ index, label, onPick, picked }) {
  const [text, setText] = useState("");
  const [matches, setMatches] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timer = useRef(null);

  function handleChange(e) {
    const v = e.target.value;
    setText(v);
    onPick(index, null);
    if (timer.current) clearTimeout(timer.current);
    if (!v.trim()) { setMatches([]); setOpen(false); return; }
    timer.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: v }),
        });
        const data = await res.json();
        setMatches(data.matches || []);
        setOpen(true);
      } catch {
        setMatches([]);
      } finally {
        setLoading(false);
      }
    }, 350);
  }

  return (
    <div className="search-field">
      <label>{label}</label>
      <input
        value={text}
        onChange={handleChange}
        onFocus={() => matches.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="회사명 입력 (예: 삼성전자)"
      />
      {picked && <div className="picked">✓ {picked.corp_name} ({picked.stock_code})</div>}
      {open && (
        <div className="dropdown">
          {loading && <div className="empty">검색 중...</div>}
          {!loading && matches.length === 0 && <div className="empty">일치하는 상장회사가 없습니다.</div>}
          {!loading && matches.map((m) => (
            <button
              key={m.corp_code}
              onMouseDown={() => {
                onPick(index, m);
                setText(m.corp_name);
                setOpen(false);
              }}
            >
              {m.corp_name} <span style={{ color: "var(--ink-soft)" }}>({m.stock_code})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function GroupedTable({ years, companies, fields, getValue, derivedRows = [] }) {
  return (
    <table>
      <thead>
        <tr className="group-row">
          <th>항목</th>
          {companies.map((c) => <th key={c.corp_code} colSpan={years.length}>{c.name}</th>)}
        </tr>
        <tr className="year-row">
          <th></th>
          {companies.map((c) => years.map((y) => <th key={c.corp_code + y}>{y}</th>))}
        </tr>
      </thead>
      <tbody>
        {fields.map(([key, label, kind]) => (
          <tr key={key}>
            <th>{label}</th>
            {companies.map((c) => years.map((y) => (
              <td className="num" key={c.corp_code + y}>
                {kind === "pct" ? fmtPct(getValue(c, y, key)) : kind === "mult" ? fmtMult(getValue(c, y, key)) : fmtNum(getValue(c, y, key))}
              </td>
            )))}
          </tr>
        ))}
        {derivedRows.map(([key, label]) => (
          <tr className="derived" key={key}>
            <th>{label}</th>
            {companies.map((c) => years.map((y) => (
              <td className="num" key={c.corp_code + y}>{fmtNum(getValue(c, y, key))}</td>
            )))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function xmlEscape(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function sheetXML(name, headerRows, bodyRows) {
  let rows = "";
  headerRows.forEach((hr) => {
    rows += "<Row>" + hr.map((c) => `<Cell><Data ss:Type="String">${xmlEscape(c)}</Data></Cell>`).join("") + "</Row>";
  });
  bodyRows.forEach((br) => {
    rows += "<Row>" + br.map((c, i) => {
      if (i === 0) return `<Cell><Data ss:Type="String">${xmlEscape(c)}</Data></Cell>`;
      const num = typeof c === "number" ? c : parseFloat(c);
      return `<Cell><Data ss:Type="Number">${Number.isFinite(num) ? num : 0}</Data></Cell>`;
    }).join("") + "</Row>";
  });
  return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${rows}</Table></Worksheet>`;
}

function exportExcel(result) {
  const { years, companies, commentary } = result;
  const header = ["항목"];
  companies.forEach((c) => years.forEach((y) => header.push(`${c.name} ${y}`)));

  function rowsFor(fields, getter) {
    return fields.map(([key, label]) => {
      const row = [label];
      companies.forEach((c) => years.forEach((y) => row.push(getter(c, y, key))));
      return row;
    });
  }

  const isRows = rowsFor(IS_FIELDS, (c, y, k) => c.byYear[y].raw[k]);
  const bsRows = rowsFor(BS_FIELDS, (c, y, k) => c.byYear[y].raw[k]);
  const cfRows = rowsFor(CF_FIELDS, (c, y, k) => c.byYear[y].raw[k]);
  const ratioRows = RATIO_FIELDS.map(([key, label]) => {
    const row = [label];
    companies.forEach((c) => years.forEach((y) => {
      const v = c.byYear[y].ratios[key];
      row.push(v === null || v === undefined ? 0 : Math.round(v * 10000) / 10000);
    }));
    return row;
  });

  const sheets = [
    sheetXML("요약(비율)", [header], ratioRows),
    sheetXML("손익계산서", [header], isRows),
    sheetXML("재무상태표", [header], bsRows),
    sheetXML("현금흐름표", [header], cfRows),
  ].join("");

  const commentaryLines = [...(commentary?.perCompany || []), commentary?.comparison || "", commentary?.disclaimer || ""];
  const commentaryRow = `<Row><Cell><Data ss:Type="String">${xmlEscape(commentaryLines.join("\n\n"))}</Data></Cell></Row>`;
  const commentarySheet = `<Worksheet ss:Name="AI 총평"><Table><Column ss:Width="600"/>${commentaryRow}</Table></Worksheet>`;

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${sheets}${commentarySheet}
</Workbook>`;

  const blob = new Blob([xml], { type: "application/vnd.ms-excel" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `재무분석_${companies.map((c) => c.name).join("_")}.xls`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function Home() {
  const [picks, setPicks] = useState([null, null, null]);
  const [baseYear, setBaseYear] = useState(String(new Date().getFullYear() - 1));
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("summary");

  function handlePick(index, company) {
    setPicks((prev) => {
      const next = [...prev];
      next[index] = company;
      return next;
    });
  }

  async function runAnalysis() {
    if (picks.some((p) => !p)) { setError("회사 3곳을 모두 검색·선택해 주세요."); return; }
    setError("");
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/financials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companies: picks.map((p) => ({ corp_code: p.corp_code, corp_name: p.corp_name })),
          baseYear,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "분석 중 오류가 발생했습니다.");
      setResult(data);
      setTab("summary");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  const getRaw = (c, y, key) => c.byYear[y]?.raw?.[key] ?? null;
  const getRatio = (c, y, key) => c.byYear[y]?.ratios?.[key] ?? null;

  return (
    <>
      <header className="app-header">
        <h1>재무<span>분석</span>기</h1>
        <span className="unit-tag">단위: 원 · OpenDART 연동</span>
        {result && (
          <nav className="tabs">
            {[["summary", "요약"], ["is", "손익계산서"], ["bs", "재무상태표"], ["cf", "현금흐름표"]].map(([k, l]) => (
              <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l}</button>
            ))}
          </nav>
        )}
        {result && <button className="btn" onClick={() => exportExcel(result)}>엑셀로 저장</button>}
      </header>

      <main className="app-main">
        <section className="search-grid">
          {[0, 1, 2].map((i) => (
            <CompanySearchField key={i} index={i} label={`회사 ${i + 1}`} onPick={handlePick} picked={picks[i]} />
          ))}
        </section>

        <section style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div className="year-field">
            <label style={{ fontSize: 13, color: "var(--ink-soft)" }}>기준연도</label>
            <input type="number" value={baseYear} onChange={(e) => setBaseYear(e.target.value)} />
          </div>
          <button className="btn" onClick={runAnalysis} disabled={loading}>
            {loading && <span className="spinner" />}
            {loading ? "조회 중..." : "분석하기"}
          </button>
          <span style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>
            기준연도 포함 최근 3개년(연결재무제표 우선)을 조회합니다.
          </span>
        </section>

        {error && <div className="error-banner">{error}</div>}

        {result && tab === "summary" && (
          <>
            <div className="kpi-grid">
              {result.companies.map((c) => {
                const lastY = result.years[result.years.length - 1];
                const d = c.byYear[lastY];
                const revGrowth = d.growth.revenueGrowth;
                const netGrowth = d.growth.netIncomeGrowth;
                return (
                  <div className="kpi-card" key={c.corp_code}>
                    <h3>{c.name}</h3>
                    <div className="year-label">{lastY}년 기준 · 전년대비</div>
                    <div className="kpi-row">
                      <div className="kpi-item">
                        <div className="label">매출액</div>
                        <div className="value num">
                          {fmtNum(d.raw.revenue)}
                          {revGrowth !== null && (
                            <span className={`delta ${revGrowth >= 0 ? "up" : "down"}`}>
                              {revGrowth >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(revGrowth))}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="kpi-item">
                        <div className="label">당기순이익</div>
                        <div className="value num">
                          {fmtNum(d.raw.netIncome)}
                          {netGrowth !== null && (
                            <span className={`delta ${netGrowth >= 0 ? "up" : "down"}`}>
                              {netGrowth >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(netGrowth))}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="kpi-item"><div className="label">ROE</div><div className="value num">{fmtPct(d.ratios.roe)}</div></div>
                      <div className="kpi-item"><div className="label">부채비율</div><div className="value num">{fmtPct(d.ratios.debtRatio)}</div></div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="table-wrap">
              <GroupedTable years={result.years} companies={result.companies} fields={RATIO_FIELDS} getValue={getRatio} />
            </div>

            <div className="insight-note">
              {result.commentary.perCompany.map((line, i) => <p key={i}><b>{line}</b></p>)}
              <p>{result.commentary.comparison}</p>
              <p className="disclaimer">{result.commentary.disclaimer}</p>
            </div>
          </>
        )}

        {result && tab === "is" && (
          <div className="table-wrap">
            <GroupedTable years={result.years} companies={result.companies} fields={IS_FIELDS} getValue={getRaw} />
          </div>
        )}
        {result && tab === "bs" && (
          <div className="table-wrap">
            <GroupedTable years={result.years} companies={result.companies} fields={BS_FIELDS} getValue={getRaw} />
          </div>
        )}
        {result && tab === "cf" && (
          <div className="table-wrap">
            <GroupedTable years={result.years} companies={result.companies} fields={CF_FIELDS} getValue={getRaw} />
          </div>
        )}
      </main>

      <footer className="app-footer">
        회사명을 검색해 정확한 상장회사를 선택한 뒤 분석하세요. 데이터 출처: OpenDART. 총평은 규칙 기반 자동 분석으로 투자 참고용입니다.
      </footer>
    </>
  );
}
