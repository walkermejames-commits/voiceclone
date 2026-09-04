import { NextResponse } from "next/server";
import { cancelSentenceGatewayJob } from "@/lib/server/projects";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await request.json();
    return NextResponse.json(await cancelSentenceGatewayJob(id, body.chapterId, body.sentenceId));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not cancel synthesis." }, { status: 400 });
  }
}
