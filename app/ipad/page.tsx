import type { Metadata } from "next";
import { MyeongdangMap } from "../MyeongdangMap";

export const metadata: Metadata = { title: "명당 Myeong-dang · 아이패드" };

// The iPad on the podium: the panels and the camera (hand tracking). Its settings and gestures go to /screen.
export default function Page() {
  return <MyeongdangMap role="ipad" />;
}
