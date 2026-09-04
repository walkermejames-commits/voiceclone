import { NextResponse } from "next/server";

import { jsonPublicError } from "@/lib/server/http-error";
import { generateSentence, saveSentence } from "@/lib/server/projects";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const project =
      body.action === "generate"
        ? await generateSentence(id, body)
        : await saveSentence(id, body);
    return NextResponse.json(project);
  } catch (error) {
    return jsonPublicError(error);
  }
}
