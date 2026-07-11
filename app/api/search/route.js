import { NextResponse } from "next/server";
import { loadCorpCodes, searchCompany } from "../../../lib/dart";

export async function POST(req) {
  try {
    const { name } = await req.json();
    if (!name || !name.trim()) {
      return NextResponse.json({ error: "회사명을 입력하세요." }, { status: 400 });
    }
    const companies = await loadCorpCodes();
    const matches = searchCompany(name, companies).slice(0, 15);
    return NextResponse.json({ matches });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
