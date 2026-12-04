import type { MetadataRoute } from "next";

// Private surfaces (panel, Mini App, API, auth flows) stay out of crawlers.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/tg", "/api", "/set-password", "/login"],
    },
  };
}
