import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Egg Shop", short_name: "Egg Shop", description: "Egg shop management system",
    start_url: "/dashboard", display: "standalone", orientation: "portrait", background_color: "#0a0908", theme_color: "#0a0908",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
