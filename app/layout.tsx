import "./globals.css";
import { Outfit } from "next/font/google";
import TopNav from "@/components/nav/TopNav";
import TabBar from "@/components/nav/TabBar";
import OfflineBanner from "@/components/OfflineBanner";
import AuthGate from "@/components/AuthGate";

// Outfit is downloaded at build time and served with the app, so it works
// offline and never calls Google from a leader's phone.
const outfit = Outfit({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-outfit", display: "swap" });

export const metadata = {
  title: "CHC Lead",
  description: "Middle school group leader tool",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent" as const, title: "CHC Lead" },
  icons: {
    icon: [
      { url: "/favicon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
};

// viewportFit "cover" lets the app run under the phone's notch and home bar;
// the header and tab bar pad themselves with the safe-area insets.
export const viewport = { themeColor: "#0A0A0A", viewportFit: "cover" as const };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={outfit.variable}>
      <body>
        <AuthGate>
          <div className="max-w-3xl mx-auto px-4 pb-[calc(7rem+env(safe-area-inset-bottom))]">
            {/* The banner goes under the header: above it, it sat under the
                iPhone status bar in the Home Screen app. */}
            <TopNav />
            <OfflineBanner />
            {children}
          </div>
          <TabBar />
        </AuthGate>
      </body>
    </html>
  );
}
