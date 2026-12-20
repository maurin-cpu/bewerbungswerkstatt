import { angemeldet, COOKIE, passwortAktiv, passwortStimmt, token } from "@/lib/auth";

export async function GET(req: Request) {
  return Response.json({ angemeldet: angemeldet(req), passwortAktiv: passwortAktiv() });
}

export async function POST(req: Request) {
  const { passwort } = (await req.json().catch(() => ({}))) as { passwort?: string };
  if (!passwortAktiv() || passwortStimmt(String(passwort ?? ""))) {
    const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        "content-type": "application/json",
        "set-cookie": `${COOKIE}=${token()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`,
      },
    });
  }
  return Response.json({ ok: false }, { status: 401 });
}
