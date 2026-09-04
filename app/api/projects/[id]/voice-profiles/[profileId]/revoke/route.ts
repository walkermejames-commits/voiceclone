import { NextResponse } from "next/server";
import { revokeVoiceProfile } from "@/lib/server/projects";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string; profileId: string }> }) {
  try {
    const { id, profileId } = await params;
    return NextResponse.json(await revokeVoiceProfile(id, profileId));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not revoke clone." }, { status: 400 });
  }
}
