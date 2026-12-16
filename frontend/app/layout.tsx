import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Turismo",
  description: "Carga y control de ocupacion turistica",
  icons: {
    icon: { url: "/el-bolson-logo-dark.png", type: "image/png" },
    apple: "/el-bolson-logo-dark.png",
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
