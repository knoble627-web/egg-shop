import "./globals.css";
export const viewport = { themeColor: "#0a0908" };
export const metadata = { title: "Egg Shop", description: "Egg shop management system", appleWebApp: { capable: true, title: "Egg Shop", statusBarStyle: "black-translucent" as const }, icons: { apple: "/icons/apple-touch-icon.png" } };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
