import type { Metadata } from "next";
import "@fontsource-variable/geist";
import "@fontsource/baskervville/400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Archivo de Oportunidades",
  description: "Bandeja privada de empleo, startups y hackatones.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="es"><body>{children}</body></html>;
}
