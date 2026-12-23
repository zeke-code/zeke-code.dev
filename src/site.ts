export interface Experience {
  role: string;
  company: string;
  url?: string;
  period: string;
  description: string;
  tags?: string[];
}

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
  experience: [
    {
      role: "DevOps Engineer",
      company: "Maggioli",
      url: "https://www.maggioli.com/",
      period: "2025 - Present",
      description:
        "I managed GCP and Kubernetes infrastructure with Terraform, cutting cluster costs by 15% and troubleshooting production incidents. I slashed GitLab CI/CD times by 70%, led ArgoCD GitOps adoption across three teams, and built Python automation tools, alongside Prometheus and Grafana dashboards.",
      tags: ["Kubernetes", "GCP", "Python", "Terraform", "CI/CD"],
    },
  ] as Experience[],
};

export function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

