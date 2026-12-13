import type { Metadata } from "next";
import { CityMap } from "../CityMap";

export const metadata: Metadata = { title: "명당 Myeong-dang · 대전" };

export default function Page() {
  return <CityMap city="daejeon" />;
}
