import { NextResponse } from "next/server";
import { fetchFinancials, deriveRatios, deriveGrowth, generateCommentary } from "../../../lib/dart";

export async function POST(req) {
  try {
    const { companies, baseYear } = await req.json();
    if (!Array.isArray(companies) || companies.length !== 3) {
      return NextResponse.json({ error: "회사 3곳을 모두 선택하세요." }, { status: 400 });
    }
    const year = parseInt(baseYear, 10);
    if (!Number.isFinite(year)) {
      return NextResponse.json({ error: "기준연도가 올바르지 않습니다." }, { status: 400 });
    }
    const years = [year - 2, year - 1, year];

    const companyResults = [];
    for (const company of companies) {
      const byYear = {};
      let prevRaw = null;
      for (const y of years) {
        const raw = await fetchFinancials(company.corp_code, y);
        const safeRaw = raw || {
          revenue: null, cogs: null, opIncome: null, netIncome: null, totalAssets: null,
          totalLiab: null, equity: null, curAssets: null, curLiab: null, inventory: null,
          interestExpense: null, ocf: null, icf: null, fcf: null,
        };
        byYear[y] = {
          raw: safeRaw,
          ratios: deriveRatios(safeRaw),
          growth: deriveGrowth(prevRaw, safeRaw),
        };
        prevRaw = safeRaw;
      }
      companyResults.push({ corp_code: company.corp_code, name: company.corp_name, byYear });
    }

    const commentary = generateCommentary(companyResults, years);

    return NextResponse.json({ years, companies: companyResults, commentary });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
