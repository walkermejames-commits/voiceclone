import { NextResponse } from "next/server";

import { jsonPublicError } from "@/lib/server/http-error";
import { generateChapter } from "@/lib/server/projects";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const project = await generateChapter(id, body.chapterId);
    return NextResponse.json(project);
  } catch (error) {
    return jsonPublicError(error);
  }
}
