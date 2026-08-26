import { NextResponse } from "next/server";

import { publicErrorBody, publicErrorStatus } from "@/lib/server/voice-gateway/errors";

export function jsonPublicError(error: unknown, fallbackStatus = 400) {
  return NextResponse.json(publicErrorBody(error), { status: publicErrorStatus(error) || fallbackStatus });
}
