import "./globals.css";

export const metadata = {
  title: "재무분석기 — 3사 비교",
  description: "OpenDART 데이터로 회사 3곳의 3개년 재무제표를 비교 분석합니다.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
