import type { Metadata } from "next";
import "./css/globals.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: "Vela",
  description: "A voice for every conversation.",
  icons: { icon: [{ url: "/vela-icon.svg", type: "image/svg+xml" }] },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
