import { NextResponse } from "next/server";

export async function GET() {
  const start = Date.now();
  const hasKey = Boolean(process.env.DART_API_KEY);
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=${process.env.DART_API_KEY || ""}`,
      { signal: controller.signal }
    );
    clearTimeout(timeout);
    const buf = await res.arrayBuffer();
    return NextResponse.json({
      hasKey,
      status: res.status,
      bytes: buf.byteLength,
      ms: Date.now() - start,
      region: process.env.VERCEL_REGION || null,
    });
  } catch (err) {
    return NextResponse.json({
      hasKey,
      error: String(err),
      ms: Date.now() - start,
      region: process.env.VERCEL_REGION || null,
    });
  }
}
