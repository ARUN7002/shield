import type { Metadata } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "TN-DIN | Tamil Nadu Disaster Intelligence Network",
  description:
    "Agentic AI-Powered Geospatial Disaster Assessment & Emergency Response Platform restricted to Tamil Nadu, India.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full flex flex-col bg-[#070b14] text-slate-100">
        {children}
      </body>
    </html>
  );
}
