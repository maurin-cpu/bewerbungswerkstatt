import { createHash, timingSafeEqual } from "node:crypto";

/** Einfacher Passwortschutz für den Prototyp. Ohne APP_PASSWORT ist er aus (nur lokal sinnvoll). */
export const COOKIE = "bw_zugang";

export function passwortAktiv(): boolean {
  return !!process.env.APP_PASSWORT;
}

export function token(): string {
  return createHash("sha256").update(`bewerbungswerkstatt:${process.env.APP_PASSWORT ?? ""}`).digest("hex");
}

export function passwortStimmt(eingabe: string): boolean {
  const a = Buffer.from(createHash("sha256").update(eingabe).digest("hex"));
  const b = Buffer.from(createHash("sha256").update(process.env.APP_PASSWORT ?? "").digest("hex"));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function angemeldet(req: Request): boolean {
  if (!passwortAktiv()) return true;
  const cookie = req.headers.get("cookie") ?? "";
  const wert = cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  return wert === token();
}
