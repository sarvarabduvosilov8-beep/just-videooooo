/**
 * Safely parses a fetch Response as JSON without throwing Safari's cryptic
 * "The string did not match the expected pattern." error when a server returns HTML/empty text.
 */
export async function readJsonSafe<T>(
  res: Response
): Promise<{ok: boolean; status: number; data: T | null; error?: string}> {
  const raw = await res.text();
  const trimmed = raw.trim();

  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      error: res.ok ? undefined : `Server bo'sh javob qaytardi (HTTP ${res.status}).`,
    };
  }

  if (res.status === 413) {
    return {
      ok: false,
      status: 413,
      data: null,
      error: "Fayl hajmi server limitidan (Vercel'da ~4 MB) oshib ketdi. Qisqaroq audio/video yoki 720p sifatni tanlang.",
    };
  }

  const looksLikeHtml = trimmed.startsWith('<!') || trimmed.startsWith('<html') || trimmed.startsWith('<HTML');
  if (looksLikeHtml) {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: `API marshruti topilmadi (HTTP ${res.status}). Vercel'da oxirgi o'zgarishlar bilan Redeploy qilganingizga ishonch hosil qiling.`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T & {error?: string};
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      error: res.ok ? undefined : parsed.error || `Server xatoligi (HTTP ${res.status}).`,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: `Serverdan noto'g'ri format qaytdi (HTTP ${res.status}).`,
    };
  }
}
