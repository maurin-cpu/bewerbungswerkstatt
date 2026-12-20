import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Die Guideline liegt als Markdown-Datei im Repo und wird zur Laufzeit gelesen.
  outputFileTracingIncludes: {
    "/api/coach": ["./prompts/**/*"],
    "/api/brief": ["./prompts/**/*"],
  },
};

export default nextConfig;
