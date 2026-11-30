import type { NextConfig } from "next";

// The dashboard is a thin client: it never imports @bront/* or holds keys. It only fetches the local
// demo control service (apps/sim/src/control.ts), which signs server-side with the demo ML-DSA keys.
const config: NextConfig = {
  reactStrictMode: true,
};

export default config;
