import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

// Áreas da Roda da Vida (exclui "outros") — únicas que aceitam foto.
const VALID_AREAS = new Set([
  "saude", "carreira", "financas", "relacionamentos",
  "desenvolvimento", "familia", "lazer", "espiritualidade",
]);

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

async function readContext(admin: ReturnType<typeof getSupabaseAdmin>, userId: string) {
  const { data: prefs, error } = await admin
    .from("user_preferences")
    .select("context, enabled_questions, onboarding_completed")
    .eq("user_id", userId)
    .maybeSingle();
  if (error && error.code !== "PGRST116") throw error;
  const context = { ...((prefs?.context as Record<string, unknown>) || {}) };
  const areaPhotos = { ...((context.area_photos as Record<string, string>) || {}) };
  return { prefs, context, areaPhotos };
}

async function writeContext(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  prefs: { enabled_questions?: unknown; onboarding_completed?: unknown } | null,
  context: Record<string, unknown>,
) {
  await admin.from("user_preferences").upsert({
    user_id: userId,
    enabled_questions: prefs?.enabled_questions || [],
    context,
    onboarding_completed: prefs?.onboarding_completed ?? true,
    updated_at: new Date().toISOString(),
  });
}

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    const area: string = body.area;
    const base64: string = body.base64;
    if (!area || !VALID_AREAS.has(area)) return NextResponse.json({ error: "Área inválida" }, { status: 400 });
    if (!base64 || typeof base64 !== "string") return NextResponse.json({ error: "Imagem obrigatória" }, { status: 400 });

    // Deriva extensão e MIME do data URL real (nunca do nome do arquivo).
    const m = base64.match(/^data:image\/([^;]+);base64,(.+)$/);
    let buffer: Buffer;
    let ext: string;
    let mime: string;
    if (m) {
      mime = `image/${m[1]}`;
      ext = m[1] === "png" ? "png" : m[1] === "webp" ? "webp" : "jpg";
      buffer = Buffer.from(m[2], "base64");
    } else {
      mime = "image/jpeg";
      ext = "jpg";
      buffer = Buffer.from(base64, "base64");
    }
    if (buffer.length > MAX_BYTES) return NextResponse.json({ error: "Imagem muito grande (máx. 5 MB)" }, { status: 400 });

    const admin = getSupabaseAdmin();
    const path = `areas/${user.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;

    // 1. Upload da nova foto.
    const { error: uploadError } = await admin.storage.from("user-content").upload(path, buffer, { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;

    // 2. Persiste o caminho (upsert primeiro) — a foto substitui a anterior.
    const { prefs, context, areaPhotos } = await readContext(admin, user.id);
    const previousPath = areaPhotos[area];
    areaPhotos[area] = path;
    context.area_photos = areaPhotos;
    await writeContext(admin, user.id, prefs, context);

    // 3. Apaga o órfão anterior só depois de persistir o novo caminho.
    if (previousPath && previousPath.startsWith("areas/") && previousPath !== path) {
      await admin.storage.from("user-content").remove([previousPath]);
    }

    return NextResponse.json({ path });
  } catch (error) {
    console.error("POST /api/planejamento/area-photo error:", error);
    return NextResponse.json({ error: "Erro ao salvar foto" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    const area: string = body.area;
    if (!area || !VALID_AREAS.has(area)) return NextResponse.json({ error: "Área inválida" }, { status: 400 });

    const admin = getSupabaseAdmin();
    const { prefs, context, areaPhotos } = await readContext(admin, user.id);
    const previousPath = areaPhotos[area];
    delete areaPhotos[area];
    context.area_photos = areaPhotos;
    // Remove a referência primeiro; o objeto no storage vira órfão inofensivo se a remoção falhar.
    await writeContext(admin, user.id, prefs, context);

    if (previousPath && previousPath.startsWith("areas/")) {
      await admin.storage.from("user-content").remove([previousPath]);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/planejamento/area-photo error:", error);
    return NextResponse.json({ error: "Erro ao remover foto" }, { status: 500 });
  }
}
