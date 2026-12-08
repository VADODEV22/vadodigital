import type { MetadataRoute } from "next";

// Lets Vado be added to the home screen, which iPhones need for notifications.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Vado",
    short_name: "Vado",
    description: "One SIM. No borders.",
    start_url: "/app",
    display: "standalone",
    background_color: "#1F1E1C",
    theme_color: "#1F1E1C",
    icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
