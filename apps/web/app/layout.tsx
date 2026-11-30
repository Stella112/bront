import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BRONT — Machine Trust Network",
  description: "Post-quantum (ML-DSA-87) release approval, fleet attestation and machine payments on QoreChain Diana testnet.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
