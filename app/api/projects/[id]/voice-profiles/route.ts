import { NextResponse } from "next/server";

import { saveVoiceProfile } from "@/lib/server/projects";
import type { ConsentStatus, PerformanceEmotion, PerformanceEnergy, PerformancePace, PerformancePitch, VoiceMode } from "@/lib/shared/types";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const formData = await request.formData();
  await saveVoiceProfile(id, {
    id: String(formData.get("id") ?? "") || undefined,
    displayName: String(formData.get("displayName") ?? ""),
    engineId: String(formData.get("engineId") ?? "windows-system-speech"),
    mode: String(formData.get("mode") ?? "windows-system-speech") as VoiceMode,
    systemVoiceName: String(formData.get("systemVoiceName") ?? "") || null,
    cloneVoiceId: String(formData.get("cloneVoiceId") ?? "") || null,
    defaultEmotion: String(formData.get("defaultEmotion") ?? "neutral") as PerformanceEmotion,
    defaultPace: String(formData.get("defaultPace") ?? "normal") as PerformancePace,
    defaultPitch: String(formData.get("defaultPitch") ?? "normal") as PerformancePitch,
    defaultEnergy: String(formData.get("defaultEnergy") ?? "normal") as PerformanceEnergy,
    accentNotes: String(formData.get("accentNotes") ?? ""),
    consentStatus: String(formData.get("consentStatus") ?? "unknown") as ConsentStatus,
    consentConfirmedBy: String(formData.get("consentConfirmedBy") ?? "") || null,
    consentEvidenceReference: String(formData.get("consentEvidenceReference") ?? "") || null,
    consentExpiresAt: String(formData.get("consentExpiresAt") ?? "") || null,
    referenceAssetIds: formData.getAll("referenceAssetIds").map((value) => String(value)).filter(Boolean),
  });
  return NextResponse.redirect(new URL(`/projects/${id}/voice-lab`, request.url));
}
