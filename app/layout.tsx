import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/AuthContext";
import { PwaProvider } from "@/components/PwaContext";
import AppShell from "@/components/AppShell";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Madhu Creations | POS & Inventory Studio",
  description: "Madhu Creations retail management software with hardware receipt printer integration",
  manifest: "/manifest.webmanifest",
  applicationName: "Madhu Creations",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Madhu Creations",
  },
  icons: {
    icon: [
      { url: "/icons/icon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/icons/icon-96x96.png", sizes: "96x96", type: "image/png" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/icons/icon-96x96.png",
    apple: [
      { url: "/icons/icon-180x180.png", sizes: "180x180", type: "image/png" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#107548",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-white text-zinc-900 font-sans">
        <PwaProvider>
          <Suspense
            fallback={
              <div className="flex min-h-screen items-center justify-center bg-white text-xs text-zinc-400 font-mono">
                Loading...
              </div>
            }
          >
            <AuthProvider>
              <AppShell>
                {children}
              </AppShell>
            </AuthProvider>
          </Suspense>
        </PwaProvider>
      </body>
    </html>
  );
}
