import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ToastProvider } from "@/components/common/Toast";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "HireSmart – AI Resume Screener",
  description: "Screen resumes against any JD with AI scoring, notes, and export.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`h-full antialiased font-sans ${geistSans.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0f172a" media="(prefers-color-scheme: dark)" />
        <link rel="icon" href="/favicon.ico" />
      </head>
      <body
        className="min-h-dvh bg-gradient-to-b from-slate-50 to-white text-slate-900 selection:bg-indigo-200/40 selection:text-slate-900 dark:from-slate-950 dark:to-slate-900 dark:text-slate-100 dark:selection:bg-indigo-400/20 dark:selection:text-slate-50"
        suppressHydrationWarning
      >
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8">
          <ToastProvider>{children}</ToastProvider>
        </div>
      </body>
    </html>
  );
}
