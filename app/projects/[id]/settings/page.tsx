import { notFound } from "next/navigation";

import { ProjectNav } from "@/components/project-nav";
import { Badge, Button, Field, Input, LinkButton, Panel, Select } from "@/components/ui";
import { getProject, getVoiceEngines } from "@/lib/server/projects";

export default async function SettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [project, engines] = await Promise.all([getProject(id).catch(() => null), getVoiceEngines()]);
  if (!project) notFound();

  return (
    <main className="mx-auto max-w-[1300px] px-6 py-8 md:px-8">
      <ProjectNav projectId={project.id} />
      <div className="mb-6">
        <p className="text-xs uppercase tracking-[0.24em] text-[var(--text-dim)]">Settings / Engines</p>
        <h1 className="mt-2 font-serif text-5xl">Voice engine configuration</h1>
      </div>

      <section className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <Panel>
          <h2 className="font-serif text-3xl">Project engine settings</h2>
          <form action={`/api/projects/${project.id}/voice-settings`} method="post" className="mt-5 grid gap-4">
            <Field label="Default engine">
              <Select name="defaultEngineId" defaultValue={project.voiceEngineSettings.defaultEngineId}>
                {engines.map((engine) => <option key={engine.id} value={engine.id}>{engine.displayName}</option>)}
              </Select>
            </Field>
            <Field label="Local voice server URL">
              <Input name="localVoiceServerUrl" defaultValue={project.voiceEngineSettings.localVoiceServerUrl} />
            </Field>
            <label className="flex items-center gap-3 text-sm text-[var(--text-soft)]">
              <input name="enableLocalCloning" type="checkbox" value="true" defaultChecked={project.voiceEngineSettings.enableLocalCloning} />
              Enable versioned local voice gateway for consented clones
            </label>
            <label className="flex items-center gap-3 text-sm text-[var(--text-soft)]">
              <input name="enableExperimentalVoiceConversion" type="checkbox" value="true" defaultChecked={project.voiceEngineSettings.enableExperimentalVoiceConversion} />
              Enable experimental voice conversion flag
            </label>
            <Button type="submit">Save engine settings</Button>
          </form>
        </Panel>

        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-3xl">Engine status</h2>
            <LinkButton href={"/projects/" + project.id + "/settings"} tone="secondary">
              Test local voice server
            </LinkButton>
          </div>
          <div className="mt-5 grid gap-4">
            {engines.map((engine) => (
              <div key={engine.id} className="rounded-2xl border border-[var(--line)] bg-[var(--panel-strong)] p-4">
                <div className="flex flex-wrap gap-2">
                  <Badge>{engine.mode}</Badge>
                  <Badge className={engine.availability.ok ? "text-green-200" : "text-yellow-200"}>
                    {engine.availability.ok ? "available" : "unavailable"}
                  </Badge>
                  {engine.id === "windows-system-speech" ? <Badge>Basic Windows narration — not voice cloning</Badge> : null}
                  {engine.supportsVoiceCloning ? <Badge>cloning-capable</Badge> : null}
                </div>
                <h3 className="mt-3 text-lg text-[var(--text-main)]">{engine.displayName}</h3>
                <p className="mt-2 text-sm leading-7 text-[var(--text-soft)]">{engine.availability.message}</p>
                <p className="mt-2 text-xs leading-6 text-[var(--text-dim)]">{engine.notes}</p>
              </div>
            ))}
          </div>
        </Panel>
      </section>
    </main>
  );
}
