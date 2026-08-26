import { NextResponse } from "next/server";

import { updateConsent } from "@/lib/server/projects";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const formData = await request.formData();
  await updateConsent(id, formData.get("consentConfirmedForVoiceReferences") === "true");
  return NextResponse.redirect(new URL(`/projects/${id}/voice-lab`, request.url));
}
