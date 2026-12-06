import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

// The iPad opens the dev server by the laptop's address on the Wi-Fi (pnpm dev:mobile); let it load the page.
const lanHosts = Object.values(networkInterfaces())
  .flat()
  .filter((net) => net && net.family === "IPv4" && !net.internal)
  .map((net) => net!.address);

const nextConfig: NextConfig = {
  devIndicators: false,
  allowedDevOrigins: [...lanHosts, "*.local", "192.168.*.*", "10.**", "172.*.*.*"],
};

export default nextConfig;
