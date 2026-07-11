import JSZip from "jszip";

const BASE_URL = "https://opendart.fss.or.kr/api";

// account_id(XBRL) 우선 매칭, 실패 시 계정명으로 폴백
const ACCOUNT_MAP = {
  revenue: [["ifrs-full_Revenue", "ifrs_Revenue"], ["매출액", "수익(매출액)", "영업수익"]],
  cogs: [["ifrs-full_CostOfSales"], ["매출원가"]],
  opIncome: [["dart_OperatingIncomeLoss"], ["영업이익"]],
  netIncome: [["ifrs-full_ProfitLoss"], ["당기순이익", "반기순이익", "분기순이익"]],
  totalAssets: [["ifrs-full_Assets"], ["자산총계"]],
  totalLiab: [["ifrs-full_Liabilities"], ["부채총계"]],
  equity: [["ifrs-full_Equity"], ["자본총계"]],
  curAssets: [["ifrs-full_CurrentAssets"], ["유동자산"]],
  curLiab: [["ifrs-full_CurrentLiabilities"], ["유동부채"]],
  inventory: [["ifrs-full_Inventories"], ["재고자산"]],
  interestExpense: [["ifrs-full_FinanceCosts"], ["이자비용", "금융비용"]],
  ocf: [["ifrs-full_CashFlowsFromUsedInOperatingActivities"], ["영업활동현금흐름", "영업활동으로인한현금흐름"]],
  icf: [["ifrs-full_CashFlowsFromUsedInInvestingActivities"], ["투자활동현금흐름", "투자활동으로인한현금흐름"]],
  fcf: [["ifrs-full_CashFlowsFromUsedInFinancingActivities"], ["재무활동현금흐름", "재무활동으로인한현금흐름"]],
};

let corpCodeCache = { data: null, ts: 0 };
const CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;

function apiKey() {
  const key = process.env.DART_API_KEY;
  if (!key) throw new Error("DART_API_KEY 환경변수가 설정되지 않았습니다.");
  return key;
}

async function callApi(path, params) {
  const query = new URLSearchParams({ ...params, crtfc_key: apiKey() });
  const res = await fetch(`${BASE_URL}/${path}?${query.toString()}`);
  if (!res.ok) throw new Error(`DART API 요청 실패: ${res.status}`);
  return res;
}

export async function loadCorpCodes() {
  if (corpCodeCache.data && Date.now() - corpCodeCache.ts < CACHE_MAX_AGE_MS) {
    return corpCodeCache.data;
  }
  const res = await callApi("corpCode.xml", {});
  const buf = Buffer.from(await res.arrayBuffer());
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file("CORPCODE.xml").async("string");

  const companies = [];
  const re = /<list>([\s\S]*?)<\/list>/g;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[1];
    const get = (tag) => {
      const mm = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`));
      return mm ? mm[1].trim() : "";
    };
    const stockCode = get("stock_code");
    if (!stockCode) continue; // 비상장사는 제외
    companies.push({
      corp_code: get("corp_code"),
      corp_name: get("corp_name"),
      stock_code: stockCode,
    });
  }
  corpCodeCache = { data: companies, ts: Date.now() };
  return companies;
}

export function searchCompany(name, companies) {
  const n = name.trim();
  const exact = companies.filter((c) => c.corp_name === n);
  if (exact.length) return exact;
  const substring = companies.filter((c) => c.corp_name.includes(n));
  if (substring.length) return substring;
  // 아주 단순한 유사도(공통 부분 문자열 길이) 기반 폴백
  const scored = companies
    .map((c) => ({ c, score: longestCommonSubstring(n, c.corp_name) }))
    .filter((x) => x.score >= Math.min(2, n.length))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  return scored.map((x) => x.c);
}

function longestCommonSubstring(a, b) {
  let best = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let k = 0;
      while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++;
      if (k > best) best = k;
    }
  }
  return best;
}

function cleanName(s) {
  return (s || "").replaceAll(" ", "").replace("(손실)", "").replace("(수익)", "");
}

function toNumber(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(String(v).replaceAll(",", ""));
  return Number.isFinite(n) ? n : null;
}

function extract(items, field) {
  const [idCandidates, nameCandidates] = ACCOUNT_MAP[field];
  for (const it of items) {
    if (idCandidates.includes(it.account_id)) return toNumber(it.thstrm_amount);
  }
  const targets = new Set(nameCandidates.map(cleanName));
  for (const it of items) {
    if (targets.has(cleanName(it.account_nm))) return toNumber(it.thstrm_amount);
  }
  return null;
}

export async function fetchFinancials(corpCode, year, reprtCode = "11011") {
  for (const fsDiv of ["CFS", "OFS"]) {
    const res = await callApi("fnlttSinglAcntAll.json", {
      corp_code: corpCode,
      bsns_year: String(year),
      reprt_code: reprtCode,
      fs_div: fsDiv,
    });
    const data = await res.json();
    if (data.status === "000") {
      const items = data.list;
      const result = {};
      for (const field of Object.keys(ACCOUNT_MAP)) result[field] = extract(items, field);
      result._fsDiv = fsDiv;
      return result;
    }
    if (data.status !== "013") {
      throw new Error(`DART API 오류 (${data.status}): ${data.message}`);
    }
  }
  return null;
}

function safeDiv(a, b) {
  if (a === null || a === undefined || b === null || b === undefined || b === 0) return null;
  return a / b;
}

export function deriveRatios(d) {
  const gross = d.revenue === null || d.cogs === null ? null : d.revenue - d.cogs;
  const quickAssets = d.curAssets === null || d.inventory === null ? null : d.curAssets - d.inventory;
  return {
    grossMargin: safeDiv(gross, d.revenue),
    opMargin: safeDiv(d.opIncome, d.revenue),
    netMargin: safeDiv(d.netIncome, d.revenue),
    roe: safeDiv(d.netIncome, d.equity),
    roa: safeDiv(d.netIncome, d.totalAssets),
    assetTurnover: safeDiv(d.revenue, d.totalAssets),
    debtRatio: safeDiv(d.totalLiab, d.equity),
    equityRatio: safeDiv(d.equity, d.totalAssets),
    currentRatio: safeDiv(d.curAssets, d.curLiab),
    quickRatio: safeDiv(quickAssets, d.curLiab),
    interestCoverage: safeDiv(d.opIncome, d.interestExpense),
  };
}

function growth(prevV, currV) {
  if (prevV === null || prevV === undefined || currV === null || currV === undefined || prevV === 0) return null;
  return (currV - prevV) / Math.abs(prevV);
}

export function deriveGrowth(prev, curr) {
  if (!prev) return { revenueGrowth: null, opIncomeGrowth: null, netIncomeGrowth: null };
  return {
    revenueGrowth: growth(prev.revenue, curr.revenue),
    opIncomeGrowth: growth(prev.opIncome, curr.opIncome),
    netIncomeGrowth: growth(prev.netIncome, curr.netIncome),
  };
}

function pctStr(v) {
  return v === null || v === undefined ? "알 수 없음" : `${(v * 100).toFixed(1)}%`;
}

// 규칙 기반 총평 생성 (외부 LLM 호출 없음)
export function generateCommentary(companyResults, years) {
  const lastY = years[years.length - 1];
  const prevY = years[years.length - 2];

  const perCompany = companyResults.map(({ name, byYear }) => {
    const last = byYear[lastY];
    const ratio = last.ratios;
    const notes = [];

    if (ratio.netMargin !== null) {
      if (ratio.netMargin >= 0.1) notes.push(`순이익률 ${pctStr(ratio.netMargin)}로 수익성이 우수합니다`);
      else if (ratio.netMargin >= 0.03) notes.push(`순이익률 ${pctStr(ratio.netMargin)}로 수익성이 양호한 편입니다`);
      else if (ratio.netMargin >= 0) notes.push(`순이익률 ${pctStr(ratio.netMargin)}로 수익성이 낮은 편입니다`);
      else notes.push(`순이익률 ${pctStr(ratio.netMargin)}로 ${lastY}년 적자를 기록했습니다`);
    }

    if (last.growth.revenueGrowth !== null) {
      if (last.growth.revenueGrowth >= 0.1) notes.push(`매출액이 전년대비 ${pctStr(last.growth.revenueGrowth)} 성장했습니다`);
      else if (last.growth.revenueGrowth >= 0) notes.push(`매출액이 전년대비 ${pctStr(last.growth.revenueGrowth)} 소폭 증가했습니다`);
      else notes.push(`매출액이 전년대비 ${pctStr(last.growth.revenueGrowth)} 감소했습니다`);
    }

    if (ratio.debtRatio !== null) {
      if (ratio.debtRatio <= 1.0) notes.push(`부채비율 ${(ratio.debtRatio * 100).toFixed(0)}%로 재무구조가 안정적입니다`);
      else if (ratio.debtRatio <= 2.0) notes.push(`부채비율 ${(ratio.debtRatio * 100).toFixed(0)}%로 무난한 수준입니다`);
      else notes.push(`부채비율 ${(ratio.debtRatio * 100).toFixed(0)}%로 레버리지가 높아 주의가 필요합니다`);
    }

    if (ratio.interestCoverage !== null) {
      if (ratio.interestCoverage < 1) notes.push(`이자보상배율이 ${ratio.interestCoverage.toFixed(1)}배로 영업이익만으로 이자비용을 감당하기 어려운 상태입니다`);
      else if (ratio.interestCoverage < 3) notes.push(`이자보상배율이 ${ratio.interestCoverage.toFixed(1)}배로 이자 부담이 다소 큰 편입니다`);
    }

    return { name, summary: `${name}: ${notes.join(", ")}.`, ratio, growth: last.growth };
  });

  const withRoe = perCompany.filter((p) => p.ratio.roe !== null);
  const bestRoe = withRoe.length ? withRoe.reduce((a, b) => (b.ratio.roe > a.ratio.roe ? b : a)) : null;
  const withGrowth = perCompany.filter((p) => p.growth.revenueGrowth !== null);
  const bestGrowth = withGrowth.length ? withGrowth.reduce((a, b) => (b.growth.revenueGrowth > a.growth.revenueGrowth ? b : a)) : null;
  const withDebt = perCompany.filter((p) => p.ratio.debtRatio !== null);
  const mostStable = withDebt.length ? withDebt.reduce((a, b) => (b.ratio.debtRatio < a.ratio.debtRatio ? b : a)) : null;

  const comparisonLines = [];
  if (bestRoe) comparisonLines.push(`${lastY}년 기준 ${bestRoe.name}의 ROE(${pctStr(bestRoe.ratio.roe)})가 3사 중 가장 높아 자기자본 활용 효율이 좋습니다.`);
  if (bestGrowth) comparisonLines.push(`매출 성장은 ${bestGrowth.name}이(가) 전년대비 ${pctStr(bestGrowth.growth.revenueGrowth)}로 가장 빠릅니다.`);
  if (mostStable) comparisonLines.push(`재무 안정성은 ${mostStable.name}의 부채비율(${(mostStable.ratio.debtRatio * 100).toFixed(0)}%)이 가장 낮아 상대적으로 우수합니다.`);

  return {
    perCompany: perCompany.map((p) => p.summary),
    comparison: comparisonLines.join(" "),
    disclaimer: "이 총평은 재무비율 임계값에 기반한 규칙 기반 자동 분석이며, 투자 판단의 근거가 아닌 참고 자료입니다.",
  };
}
