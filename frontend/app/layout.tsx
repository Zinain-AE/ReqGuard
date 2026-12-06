import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import LiquidBackground from "@/components/LiquidBackground";
import "./globals.css";

// Variable font: every weight in one file
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

// Used for IDs: REQ-017, SCRUM-7, commit hashes
const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  weight: ["400", "500"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ReqGuard",
  description: "Requirement, code and test traceability with release readiness reports",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="relative isolate flex min-h-full flex-col">
        <LiquidBackground />
        {children}
      </body>
    </html>
  );
}
