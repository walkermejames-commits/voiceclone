import { notFound } from "next/navigation";

import { ProjectNav } from "@/components/project-nav";
import { Badge, Button, Field, Input, Panel, Select, Textarea } from "@/components/ui";
import { getProject, getVoiceEngines } from "@/lib/server/projects";

const CONSENT = ["unknown", "confirmed", "denied", "reference-only"];
const MODES = ["windows-system-speech", "cloned-local", "synthetic-local", "external-placeholder"];
const EMOTIONS = ["neutral", "warm", "angry", "frightened", "amused", "commanding", "whisper", "formal", "frantic"];

export default async function VoiceLabPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await getProject(id).catch(() => null);
  if (!project) notFound();
  const engines = await getVoiceEngines(project);

  return (
    <main className="mx-auto max-w-[1500px] px-6 py-8 md:px-8">
      <ProjectNav projectId={project.id} />
      <div className="mb-6">
        <p className="text-xs uppercase tracking-[0.24em] text-[var(--text-dim)]">Voice Lab</p>
        <h1 className="mt-2 font-serif text-5xl">References, consent, and profiles</h1>
      </div>

      <Panel className="mb-6 border-yellow-500/40 bg-yellow-950/20">
        <form action={`/api/projects/${project.id}/consent`} method="post" className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="font-serif text-2xl">Consent gate for cloning-capable engines</h2>
            <p className="mt-2 text-sm leading-7 text-[var(--text-soft)]">
              Confirm this only for voice references you have rights or explicit permission to use. The app will never claim cloned audio is generated unless a configured cloning engine actually produces it.
            </p>
          </div>
          <label className="flex items-center gap-3 text-sm text-[var(--text-soft)]">
            <input name="consentConfirmedForVoiceReferences" type="checkbox" value="true" defaultChecked={project.consentConfirmedForVoiceReferences} />
            I have rights/consent
          </label>
          <Button type="submit">Save consent</Button>
        </form>
      </Panel>

      <section className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <Panel>
          <h2 className="font-serif text-3xl">Create voice profile</h2>
          <form action={`/api/projects/${project.id}/voice-profiles`} method="post" className="mt-5 grid gap-4">
            <Field label="Display name"><Input name="displayName" placeholder="Duck - Windows Zira" required /></Field>
            <Field label="Engine"><Select name="engineId" defaultValue="windows-system-speech">{engines.map((engine) => <option key={engine.id} value={engine.id}>{engine.displayName}</option>)}</Select></Field>
            <Field label="Mode"><Select name="mode" defaultValue="windows-system-speech">{MODES.map((mode) => <option key={mode}>{mode}</option>)}</Select></Field>
            <Field label="Windows voice name"><Input name="systemVoiceName" defaultValue={project.narrator.voice} /></Field>
            <Field label="Clone voice id" hint="Filled after gateway enrollment"><Input name="cloneVoiceId" placeholder="server-issued voice id" /></Field>
            <Field label="Default emotion"><Select name="defaultEmotion" defaultValue="neutral">{EMOTIONS.map((item) => <option key={item}>{item}</option>)}</Select></Field>
            <Field label="Consent status"><Select name="consentStatus" defaultValue="reference-only">{CONSENT.map((item) => <option key={item}>{item}</option>)}</Select></Field>
            <Field label="Consent confirmed by"><Input name="consentConfirmedBy" placeholder="studio operator" /></Field>
            <Field label="Consent evidence"><Input name="consentEvidenceReference" placeholder="studio://consent/profile" /></Field>
            <Field label="Consent expiry (ISO)"><Input name="consentExpiresAt" placeholder="2027-08-26T00:00:00.000Z" /></Field>
            <Field label="Linked cloning sources">
              <div className="grid gap-2 rounded-2xl border border-[var(--line)] p-3">
                {project.referenceNarrationAssets.length === 0 ? (
                  <p className="text-sm text-[var(--text-soft)]">Upload cloning-source recordings first.</p>
                ) : project.referenceNarrationAssets.map((asset) => (
                  <label key={asset.id} className="flex items-center gap-2 text-sm text-[var(--text-soft)]">
                    <input type="checkbox" name="referenceAssetIds" value={asset.id} />
                    {asset.title} ({asset.assetType}/{asset.permissionStatus})
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Accent/style notes"><Textarea name="accentNotes" rows={3} /></Field>
            <p className="text-xs leading-6 text-[var(--text-dim)]">
              XTTS v2 uses reference-based cloning, not model fine-tuning. Cloning requires project consent, confirmed profile consent, and confirmed cloning-source recordings. Unsupported controls stay labeled and are not sent to the gateway.
            </p>
            <Button type="submit">Save voice profile</Button>
          </form>
        </Panel>

        <Panel>
          <h2 className="font-serif text-3xl">Voice profiles</h2>
          <div className="mt-5 grid gap-4">
            {project.voiceProfiles.map((profile) => (
              <div key={profile.id} className="rounded-2xl border border-[var(--line)] bg-[var(--panel-strong)] p-4">
                <div className="flex flex-wrap gap-2"><Badge>{profile.mode}</Badge><Badge>{profile.engineId}</Badge><Badge>{profile.consentStatus}</Badge></div>
                <h3 className="mt-3 text-lg text-[var(--text-main)]">{profile.displayName}</h3>
                <p className="mt-2 text-sm text-[var(--text-soft)]">System voice: {profile.systemVoiceName || "None"} | Clone id: {profile.cloneVoiceId || "None"}</p>
                <p className="text-sm text-[var(--text-soft)]">Linked sources: {profile.referenceAssetIds.length}</p>
                {profile.engineId === "local-clone-placeholder" ? (
                  <form action={`/api/projects/${project.id}/voice-profiles/enroll`} method="post" className="mt-3">
                    <input type="hidden" name="voiceProfileId" value={profile.id} />
                    <Button type="submit" className="h-10 px-4 text-sm">Enroll with local gateway</Button>
                  </form>
                ) : null}
              </div>
            ))}
          </div>
        </Panel>
      </section>

      <section className="mt-6 grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <Panel>
          <h2 className="font-serif text-3xl">Upload reference voice audio</h2>
          <form action={`/api/projects/${project.id}/reference-assets/upload`} method="post" encType="multipart/form-data" className="mt-5 grid gap-4">
            <Field label="Audio file"><Input name="file" type="file" accept=".mp3,.wav,.m4a,audio/*" required /></Field>
            <Field label="Title"><Input name="title" placeholder="Duck consented sample 01" /></Field>
            <Field label="Asset type"><Select name="assetType" defaultValue="reference-only"><option>reference-only</option><option>cloning-source</option><option>pronunciation-reference</option><option>pacing-reference</option><option>style-reference</option></Select></Field>
            <Field label="Assigned character"><Select name="assignedCharacterId" defaultValue=""><option value="">Unassigned</option>{project.characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}</Select></Field>
            <Field label="Who is the voice?"><Input name="voiceSource" placeholder="James, actor name, licensed dataset, etc." /></Field>
            <Field label="Permission status"><Select name="permissionStatus" defaultValue="unknown">{CONSENT.map((item) => <option key={item}>{item}</option>)}</Select></Field>
            <Field label="Permission notes"><Textarea name="permissionNotes" rows={3} /></Field>
            <Field label="Intended use"><Input name="intendedUse" placeholder="Duck character voice reference" /></Field>
            <Field label="Style notes"><Textarea name="notes" rows={3} /></Field>
            <Button type="submit">Upload reference</Button>
          </form>
        </Panel>

        <Panel>
          <h2 className="font-serif text-3xl">Reference assets</h2>
          <div className="mt-5 grid gap-4">
            {project.referenceNarrationAssets.map((asset) => (
              <div key={asset.id} className="rounded-2xl border border-[var(--line)] bg-[var(--panel-strong)] p-4">
                <div className="flex flex-wrap gap-2"><Badge>{asset.assetType}</Badge><Badge>{asset.permissionStatus}</Badge><Badge>reference audio</Badge></div>
                <h3 className="mt-3 text-lg text-[var(--text-main)]">{asset.title}</h3>
                <p className="mt-2 text-sm leading-7 text-[var(--text-soft)]">Source: {asset.voiceSource || "Not recorded"} | Use: {asset.intendedUse || "Not recorded"}</p>
                <p className="text-sm text-[var(--text-soft)]">Quality: {asset.qualityFlags.join(", ") || "not checked"}</p>
              </div>
            ))}
          </div>
        </Panel>
      </section>
    </main>
  );
}
