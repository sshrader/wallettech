import type { ReactNode } from "react";

export const metadata = { title: "Wallettech", robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: 32, maxWidth: 960 }}>
        {children}
      </body>
    </html>
  );
}
