


import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Call the backend billing service
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
    const resp = await fetch(`${backendUrl}/billing/usage`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      // Tell Next.js not to cache at all
      next: { revalidate: 0 },
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      return NextResponse.json(
        { error: "Failed to fetch billing usage", status: resp.status, body: text },
        { status: resp.status }
      );
    }

    const data = await resp.json();
    return NextResponse.json(data, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      { error: "Billing usage route failed", details: err?.message },
      { status: 500 }
    );
  }
}