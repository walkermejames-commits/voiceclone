import { NextResponse } from "next/server";

import { jsonPublicError } from "@/lib/server/http-error";
import { enrollVoiceProfile } from "@/lib/server/projects";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const formData = await request.formData();
    const voiceProfileId = String(formData.get("voiceProfileId") ?? "");
    await enrollVoiceProfile(id, voiceProfileId);
    return NextResponse.redirect(new URL(`/projects/${id}/voice-lab`, request.url));
  } catch (error) {
    return jsonPublicError(error);
  }
}
