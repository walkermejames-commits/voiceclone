import { LinkButton } from "@/components/ui";

const ITEMS = [
  ["Project", ""],
  ["Cast", "/cast"],
  ["Voice Lab", "/voice-lab"],
  ["Scenes", "/scenes"],
  ["SFX Library", "/sfx"],
  ["Settings / Engines", "/settings"],
  ["Booth", "/booth"],
];

export function ProjectNav({ projectId }: { projectId: string }) {
  return (
    <nav className="mb-6 flex flex-wrap gap-3">
      <LinkButton href="/" tone="ghost">Dashboard</LinkButton>
      {ITEMS.map(([label, suffix]) => (
        <LinkButton key={label} href={`/projects/${projectId}${suffix}`} tone="secondary">
          {label}
        </LinkButton>
      ))}
      <LinkButton href="/health" tone="ghost">Health</LinkButton>
    </nav>
  );
}
