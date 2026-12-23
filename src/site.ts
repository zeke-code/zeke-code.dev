export const site = {
  name: "Ezechiele",
  title: "Ezechiele / zeke-code",
  tagline: "",
  description: "Personal website and blog of Ezechiele.",
  links: [
    { label: "GitHub", href: "https://github.com/zeke-code" },
    { label: "LinkedIn", href: "https://linkedin.com/in/ezechiele-spina" },
    { label: "Email", href: "mailto:ezechiele.spina@gmail.com" },
  ],
};

export function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

