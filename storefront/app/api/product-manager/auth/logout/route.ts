import { NextResponse } from "next/server"
import {
  clearPMSessionCookie,
  getProductManagerSession,
  invalidateProductManagerSession,
  isSameOriginRequest,
  isSecureRequest,
} from "@/lib/pm-auth"

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 })
  }

  const session = await getProductManagerSession()
  if (session) {
    await invalidateProductManagerSession(session)
  }

  const response = NextResponse.json({
    success: true,
    message: "Logged out successfully",
  })
  clearPMSessionCookie(response, isSecureRequest(request))
  return response
}
