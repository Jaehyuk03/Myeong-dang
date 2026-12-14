import type { Metadata } from "next";
import { MyeongdangMap } from "../MyeongdangMap";
import { ScreenPlace } from "../ScreenPlace";

export const metadata: Metadata = { title: "명당 Myeong-dang · 스크린" };

// The exhibition screen: the map only. The iPad (/ipad) sets everything; the two meet through the relay.
// ScreenPlace: where the picture sits on the wall (↑ ↓ on this laptop).
export default function Page() {
  return (
    <>
      <MyeongdangMap role="screen" />
      <ScreenPlace />
    </>
  );
}
