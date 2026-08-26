import { NextResponse } from "next/server";

import { jsonPublicError } from "@/lib/server/http-error";
import { updateVoiceEngineSettings } from "@/lib/server/projects";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const formData = await request.formData();
    await updateVoiceEngineSettings(id, {
      defaultEngineId: String(formData.get("defaultEngineId") ?? "windows-system-speech"),
      localVoiceServerUrl: String(formData.get("localVoiceServerUrl") ?? "http://127.0.0.1:8090"),
      enableLocalCloning: formData.get("enableLocalCloning") === "true",
      enableExperimentalVoiceConversion: formData.get("enableExperimentalVoiceConversion") === "true",
      outputFormat: "wav",
    });
    return NextResponse.redirect(new URL(`/projects/${id}/settings`, request.url));
  } catch (error) {
    return jsonPublicError(error);
  }
}
