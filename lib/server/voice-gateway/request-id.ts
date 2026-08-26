import { createHash } from "node:crypto";

export interface SynthesisIdentity {
  projectId: string;
  voiceId: string;
  text: string;
  language: string;
  seed: number;
  controls: Record<string, unknown>;
}

export function synthesisRequestId(identity: SynthesisIdentity): string {
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        projectId: identity.projectId,
        voiceId: identity.voiceId,
        text: identity.text.trim(),
        language: identity.language,
        seed: identity.seed,
        controls: identity.controls,
      }),
    )
    .digest("hex");
  return `req-${digest.slice(0, 24)}`;
}

export function synthesisSeed(projectId: string, sentenceId: string, text: string): number {
  const digest = createHash("sha256").update(`${projectId}\n${sentenceId}\n${text}`).digest();
  return digest.readUInt32BE(0) % 2_147_483_647;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}
