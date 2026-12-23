import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://ezechiele.dev",
  markdown: {
    shikiConfig: {
      themes: {
        light: "rose-pine-dawn",
        dark: "vitesse-dark",
      },
    },
  },
});
