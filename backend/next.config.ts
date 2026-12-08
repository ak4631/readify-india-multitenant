import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.png" }];
  },
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
};
export default config;
