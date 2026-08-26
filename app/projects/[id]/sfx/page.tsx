import { notFound } from "next/navigation";

import { ProjectNav } from "@/components/project-nav";
import { Badge, Panel } from "@/components/ui";
import { getProject } from "@/lib/server/projects";

const TAGS = ["[sfx: rain]", "[sfx: door]", "[sfx: footsteps]", "[sfx: thunder]", "[sfx: crowd]", "[sfx: fire]", "[sfx: glass]", "[sfx: paper]", "[ambience: courtroom]", "[ambience: street-night]", "[ambience: storm]", "[pause: 1000]"];

export default async function SfxPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await getProject(id).catch(() => null);
  if (!project) notFound();

  return (
    <main className="mx-auto max-w-[1300px] px-6 py-8 md:px-8">
      <ProjectNav projectId={project.id} />
      <div className="mb-6">
        <p className="text-xs uppercase tracking-[0.24em] text-[var(--text-dim)]">SFX Library</p>
        <h1 className="mt-2 font-serif text-5xl">Effects and ambience</h1>
      </div>

      <Panel className="mb-6">
        <h2 className="font-serif text-3xl">Supported script tags</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {TAGS.map((tag) => <Badge key={tag}>{tag}</Badge>)}
        </div>
        <p className="mt-4 text-sm leading-7 text-[var(--text-soft)]">
          Current SFX are generated placeholders unless marked uploaded or bundled. They are not copyrighted sound effects. Ambience tags are stored for the audio-play workflow; full background-bed mixing is planned after sequential scene export.
        </p>
      </Panel>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {project.sfxLibrary.map((asset) => (
          <Panel key={asset.id}>
            <div className="flex flex-wrap gap-2">
              <Badge>{asset.source}</Badge>
              <Badge>{asset.category}</Badge>
            </div>
            <h2 className="mt-4 font-serif text-2xl capitalize">{asset.name}</h2>
            <p className="mt-2 text-sm text-[var(--text-soft)]">Tag: [sfx: {asset.tag}]</p>
            <p className="mt-2 text-sm leading-7 text-[var(--text-soft)]">{asset.notes || "No notes."}</p>
          </Panel>
        ))}
      </div>
    </main>
  );
}
