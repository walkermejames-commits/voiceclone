import { notFound } from "next/navigation";

import { ProjectNav } from "@/components/project-nav";
import { Badge, Button, Field, Input, Panel, Select, Textarea } from "@/components/ui";
import { getProject } from "@/lib/server/projects";

const ROLES = ["narrator", "protagonist", "antagonist", "chorus", "crowd", "creature", "object", "system"];
const EMOTIONS = ["neutral", "warm", "angry", "frightened", "amused", "seductive", "exhausted", "commanding", "whisper", "grief", "sarcastic", "ecstatic", "formal", "frantic"];
const LEVELS = ["very-low", "low", "normal", "high", "very-high"];
const PACE = ["very-slow", "slow", "normal", "fast", "very-fast"];
const ENERGY = ["flat", "soft", "normal", "bright", "intense"];
const MODES = ["windows-system-speech", "cloned-local", "synthetic-local", "external-placeholder"];

export default async function CastPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await getProject(id).catch(() => null);
  if (!project) notFound();

  return (
    <main className="mx-auto max-w-[1500px] px-6 py-8 md:px-8">
      <ProjectNav projectId={project.id} />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-[var(--text-dim)]">Cast</p>
          <h1 className="mt-2 font-serif text-5xl">Characters and voices</h1>
        </div>
        <Badge>{project.characters.filter((character) => !character.isArchived).length} active</Badge>
      </div>

      <section className="grid gap-5 xl:grid-cols-2">
        {project.characters.map((character) => (
          <Panel key={character.id} className={character.isArchived ? "opacity-60" : ""}>
            <form action={`/api/projects/${project.id}/cast`} method="post" className="grid gap-4">
              <input type="hidden" name="id" value={character.id} />
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{character.role}</Badge>
                <Badge>{character.defaultVoiceMode}</Badge>
                {character.isArchived ? <Badge>archived</Badge> : null}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Name"><Input name="name" defaultValue={character.name} /></Field>
                <Field label="Short name"><Input name="shortName" defaultValue={character.shortName} /></Field>
                <Field label="Role"><Select name="role" defaultValue={character.role}>{ROLES.map((item) => <option key={item}>{item}</option>)}</Select></Field>
                <Field label="Colour"><Input name="colourTag" type="color" defaultValue={character.colourTag} /></Field>
                <Field label="Voice mode"><Select name="defaultVoiceMode" defaultValue={character.defaultVoiceMode}>{MODES.map((item) => <option key={item}>{item}</option>)}</Select></Field>
                <Field label="Assigned voice"><Select name="assignedVoiceId" defaultValue={character.assignedVoiceId ?? ""}><option value="">No voice assigned</option>{project.voiceProfiles.map((voice) => <option key={voice.id} value={voice.id}>{voice.displayName}</option>)}</Select></Field>
                <Field label="Emotion"><Select name="defaultEmotion" defaultValue={character.defaultEmotion}>{EMOTIONS.map((item) => <option key={item}>{item}</option>)}</Select></Field>
                <Field label="Pace"><Select name="defaultPace" defaultValue={character.defaultPace}>{PACE.map((item) => <option key={item}>{item}</option>)}</Select></Field>
                <Field label="Pitch"><Select name="defaultPitch" defaultValue={character.defaultPitch}>{LEVELS.map((item) => <option key={item}>{item}</option>)}</Select></Field>
                <Field label="Energy"><Select name="defaultEnergy" defaultValue={character.defaultEnergy}>{ENERGY.map((item) => <option key={item}>{item}</option>)}</Select></Field>
              </div>
              <Field label="Description"><Textarea name="description" rows={3} defaultValue={character.description} /></Field>
              <Field label="Personality notes"><Textarea name="personalityNotes" rows={3} defaultValue={character.personalityNotes} /></Field>
              <Field label="Performance notes"><Textarea name="performanceNotes" rows={3} defaultValue={character.performanceNotes} /></Field>
              <Field label="Accent notes"><Input name="defaultAccent" defaultValue={character.defaultAccent} /></Field>
              <div className="flex flex-wrap gap-3">
                <Button type="submit">Save character</Button>
                <Button type="submit" name="action" value="mark-narrator" tone="secondary">Mark narrator</Button>
                <Button type="submit" name="action" value="archive" tone="ghost">Archive</Button>
              </div>
            </form>
          </Panel>
        ))}

        <Panel>
          <form action={`/api/projects/${project.id}/cast`} method="post" className="grid gap-4">
            <h2 className="font-serif text-3xl">Add character</h2>
            <Field label="Name"><Input name="name" placeholder="Duck" required /></Field>
            <Field label="Short name"><Input name="shortName" placeholder="Duck" /></Field>
            <Field label="Role"><Select name="role" defaultValue="protagonist">{ROLES.map((item) => <option key={item}>{item}</option>)}</Select></Field>
            <Field label="Assigned voice"><Select name="assignedVoiceId" defaultValue="voice-windows-narrator">{project.voiceProfiles.map((voice) => <option key={voice.id} value={voice.id}>{voice.displayName}</option>)}</Select></Field>
            <Button type="submit">Add character</Button>
          </form>
        </Panel>
      </section>
    </main>
  );
}
