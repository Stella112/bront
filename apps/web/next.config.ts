import type { NextConfig } from "next";

// The dashboard is a thin client: all signing happens server-side (apps/control) or on the machine itself
// (/machine). It talks to same-origin /api/control, /api/relayer and /agents/<n>/status.
// - On the VPS, Caddy routes those paths to the local services (scripts/vps/Caddyfile.bront).
// - On Vercel (BRONT_ORIGIN set), Next.js rewrites them to the VPS origin, so the same build works there.
//   The VPS still sets X-Bront-Public on every request it proxies, so its public allowlists, admin token checks
//   and rate limits apply unchanged.
const ORIGIN = process.env.BRONT_ORIGIN; // e.g. https://bront.38-49-209-149.sslip.io

const config: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    if (!ORIGIN) return [];
    return [
      { source: "/api/:path*", destination: `${ORIGIN}/api/:path*` },
      { source: "/agents/:n/status", destination: `${ORIGIN}/agents/:n/status` },
    ];
  },
};

export default config;
