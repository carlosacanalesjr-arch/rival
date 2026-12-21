// The web app manifest: lets members add Kairos to their Home Screen. On iPhone, push
// notifications only work from the Home Screen app (Settings → Turn on notifications).
export default function manifest() {
  return {
    name: "Kairos",
    short_name: "Kairos",
    description: "Train. Compete. Conquer.",
    start_url: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
