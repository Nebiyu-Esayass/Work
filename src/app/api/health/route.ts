import { NextResponse } from "next/server";
import { isPublicSubmissionsEnabled } from "@/lib/security";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    submissionsEnabled: isPublicSubmissionsEnabled(),
  });
}
