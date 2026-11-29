import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "명당 Myeong-dang",
  description: "이 가격 중 얼마가 '살기' 위한 값이고, 얼마가 '사기' 위한 값인가? 서울의 땅값을 풍수의 살기 값과 실거래가로 나눠 보는 3D 지도.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
