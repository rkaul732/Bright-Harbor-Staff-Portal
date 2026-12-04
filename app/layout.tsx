import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bright Harbor Staff Portal",
  description: "Your home for time off, surveys, and recognition at Bright Harbor Healthcare.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
