import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = process.cwd();

async function includes(file, snippets) {
  const content = await readFile(path.join(root, file), "utf8");
  for (const snippet of snippets) {
    if (!content.includes(snippet)) {
      throw new Error(`${file} is missing ${snippet}`);
    }
  }
}

await includes("lib/server/parser.ts", ["SPEAKER_COLON_PATTERN", "BRACKET_SPEAKER_PATTERN", "AT_SPEAKER_PATTERN"]);
await includes("lib/server/voice-engines/registry.ts", ["windowsSystemSpeechEngine", "localClonePlaceholderEngine"]);
await includes("lib/server/voice-gateway/client.ts", ["/v1/synthesis", "waitForJob"]);
await includes("lib/server/consent-policy.ts", ["evaluateConsentPolicy", "CONSENT_REQUIRED", "REFERENCE_PERMISSION_REQUIRED"]);
await includes("lib/server/projects.ts", ["saveCharacter", "saveVoiceProfile", "generation-report.json", "consent-report.json", "enrollVoiceProfile"]);
await includes("app/projects/[id]/cast/page.tsx", ["Characters and voices"]);
await includes("app/projects/[id]/voice-lab/page.tsx", ["Consent gate"]);
await includes("app/projects/[id]/scenes/page.tsx", ["Audio play builder"]);
await includes("app/projects/[id]/sfx/page.tsx", ["Effects and ambience"]);
await includes("app/projects/[id]/settings/page.tsx", ["Voice engine configuration"]);
await includes("docs/voice-clone-research-roadmap.md", ["Findings ordered by severity", "Itemized delivery backlog", "Model bake-off"]);
await includes("docs/ai-team-prompts.md", ["Technical lead and architecture owner", "Speech ML evaluation engineer", "Integration reviewer and release captain"]);

console.log("Audio play workflow verification passed");
