import type { Metadata } from "next";
import { MyeongdangMap } from "../MyeongdangMap";

export const metadata: Metadata = { title: "명당 Myeong-dang · 스크린" };

// The exhibition screen: the map only. The iPad (/ipad) sets everything; the two meet through the relay.
export default function Page() {
  return <MyeongdangMap role="screen" />;
}
