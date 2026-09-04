import { NextResponse } from "next/server";
import { enrollVoiceProfile } from "@/lib/server/projects";
import type { VoiceConsentRecord } from "@/lib/shared/types";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; profileId: string }> }) {
  try {
    const { id, profileId } = await params;
    const form = await request.formData();
    const consent: VoiceConsentRecord = {
      subjectName: String(form.get("subjectName") ?? "").trim(), subjectRole: String(form.get("subjectRole") ?? "performer") as "performer" | "voice-owner",
      confirmedBy: String(form.get("confirmedBy") ?? "").trim(), confirmedAt: new Date().toISOString(), evidenceReference: String(form.get("evidenceReference") ?? "").trim(),
      allowedUses: ["enrollment", "synthesis", "evaluation", "export"], expiresAt: String(form.get("expiresAt") ?? "").trim() || null,
      status: "confirmed" as const, revoked: false, revokedAt: null, sourceHashes: [], notes: String(form.get("notes") ?? "").trim(),
    };
    await enrollVoiceProfile(id, profileId, consent);
    return NextResponse.redirect(new URL(`/projects/${id}/voice-lab`, request.url));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Voice enrollment failed" }, { status: 400 });
  }
}
