import type { Metadata } from "next";
import { CityMap } from "../CityMap";

export const metadata: Metadata = { title: "명당 Myeong-dang · 뉴욕" };

export default function Page() {
  return <CityMap city="nyc" />;
}
