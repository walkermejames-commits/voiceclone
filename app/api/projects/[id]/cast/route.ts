import { NextResponse } from "next/server";

import { saveCharacter } from "@/lib/server/projects";
import type { CharacterRole, PerformanceEmotion, PerformanceEnergy, PerformancePace, PerformancePitch, VoiceMode } from "@/lib/shared/types";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const formData = await request.formData();
  const action = String(formData.get("action") ?? "");
  await saveCharacter(id, {
    action,
    id: String(formData.get("id") ?? "") || undefined,
    name: String(formData.get("name") ?? ""),
    shortName: String(formData.get("shortName") ?? ""),
    role: (action === "mark-narrator"
      ? "narrator"
      : String(formData.get("role") ?? "protagonist")) as CharacterRole,
    description: String(formData.get("description") ?? ""),
    personalityNotes: String(formData.get("personalityNotes") ?? ""),
    performanceNotes: String(formData.get("performanceNotes") ?? ""),
    defaultEmotion: String(formData.get("defaultEmotion") ?? "neutral") as PerformanceEmotion,
    defaultPace: String(formData.get("defaultPace") ?? "normal") as PerformancePace,
    defaultPitch: String(formData.get("defaultPitch") ?? "normal") as PerformancePitch,
    defaultEnergy: String(formData.get("defaultEnergy") ?? "normal") as PerformanceEnergy,
    defaultAccent: String(formData.get("defaultAccent") ?? ""),
    defaultVoiceMode: String(formData.get("defaultVoiceMode") ?? "windows-system-speech") as VoiceMode,
    assignedVoiceId: String(formData.get("assignedVoiceId") ?? "") || null,
    colourTag: String(formData.get("colourTag") ?? "#f4b860"),
  });
  return NextResponse.redirect(new URL(`/projects/${id}/cast`, request.url));
}
