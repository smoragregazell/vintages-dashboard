import "./globals.css";
export const metadata = { title: "Vintages Dashboard", description: "Demo" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
