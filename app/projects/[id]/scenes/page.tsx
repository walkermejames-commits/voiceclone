import { notFound } from "next/navigation";

import { ProjectNav } from "@/components/project-nav";
import { Badge, LinkButton, Panel } from "@/components/ui";
import { getProject } from "@/lib/server/projects";

export default async function ScenesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await getProject(id).catch(() => null);
  if (!project) notFound();

  return (
    <main className="mx-auto max-w-[1500px] px-6 py-8 md:px-8">
      <ProjectNav projectId={project.id} />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-[var(--text-dim)]">Scenes</p>
          <h1 className="mt-2 font-serif text-5xl">Audio play builder</h1>
        </div>
        <Badge>{project.audioScenes.length} scenes</Badge>
      </div>

      <div className="grid gap-6">
        {project.audioScenes.map((scene) => (
          <Panel key={scene.id}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-serif text-3xl">{scene.title}</h2>
                <p className="mt-2 text-sm text-[var(--text-soft)]">
                  Sequential scene preview uses existing chapter WAV assembly. Ambience beds are stored now; full background mixing is a later phase.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <LinkButton href={`/projects/${project.id}`} tone="secondary">Open generator</LinkButton>
                <LinkButton href={`/api/projects/${project.id}/export?chapterId=${scene.chapterId}`}>Export scene WAV</LinkButton>
              </div>
            </div>
            <div className="mt-5 grid gap-3">
              {scene.orderedLines.map((line) => (
                <div key={line.id} className="rounded-2xl border border-[var(--line)] bg-[var(--panel-strong)] p-4">
                  <div className="flex flex-wrap gap-2">
                    <Badge>{line.speakerName || "Narrator"}</Badge>
                    <Badge>{line.emotion}</Badge>
                    <Badge>{line.pace}</Badge>
                    <Badge>{line.pitch}</Badge>
                    <Badge>{line.generationStatus}</Badge>
                    {line.sfxTags.map((tag) => <Badge key={tag}>sfx: {tag}</Badge>)}
                    {line.ambienceTags.map((tag) => <Badge key={tag}>ambience: {tag}</Badge>)}
                  </div>
                  <p className="mt-3 text-sm leading-7 text-[var(--text-main)]">{line.text}</p>
                  {line.directionNotes ? <p className="mt-2 text-xs text-[var(--text-soft)]">Direction: {line.directionNotes}</p> : null}
                </div>
              ))}
            </div>
          </Panel>
        ))}
      </div>
    </main>
  );
}
