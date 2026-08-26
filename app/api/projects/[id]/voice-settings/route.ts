import { NextResponse } from "next/server";

import { updateVoiceEngineSettings } from "@/lib/server/projects";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const formData = await request.formData();
  await updateVoiceEngineSettings(id, {
    defaultEngineId: String(formData.get("defaultEngineId") ?? "windows-system-speech"),
    localVoiceServerUrl: String(formData.get("localVoiceServerUrl") ?? "http://localhost:7860"),
    enableLocalCloning: formData.get("enableLocalCloning") === "true",
    enableExperimentalVoiceConversion: formData.get("enableExperimentalVoiceConversion") === "true",
    outputFormat: "wav",
  });
  return NextResponse.redirect(new URL(`/projects/${id}/settings`, request.url));
}
