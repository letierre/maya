import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "Nenhum arquivo enviado" }, { status: 400 });
    }

    // Aceita apenas imagens; deriva a extensão do MIME real (nunca do nome do
    // arquivo) e limita o tamanho. Evita HTML/SVG/executável numa bucket pública.
    const AVATAR_TYPES: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    };
    const ext = AVATAR_TYPES[file.type];
    if (!ext) {
      return NextResponse.json({ error: "Formato inválido. Envie JPG, PNG ou WEBP." }, { status: 400 });
    }
    const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB
    if (file.size > MAX_AVATAR_BYTES) {
      return NextResponse.json({ error: "Imagem muito grande (máx. 5 MB)." }, { status: 400 });
    }

    const fileName = `${user.id}_${Date.now()}.${ext}`;

    const admin = getSupabaseAdmin();

    // Upload to Supabase Storage
    const buffer = await file.arrayBuffer();
    const { error: uploadError } = await admin.storage
      .from("avatars")
      .upload(fileName, buffer, {
        contentType: file.type,
        upsert: true,
      });

    if (uploadError) throw uploadError;

    // Get public URL
    const { data: urlData } = admin.storage
      .from("avatars")
      .getPublicUrl(fileName);

    const avatarUrl = urlData.publicUrl;

    // Store avatar URL in user_preferences (DB) — NOT in JWT metadata
    const { data: prefs, error: prefsErr } = await admin
      .from("user_preferences")
      .select("context, enabled_questions, onboarding_completed")
      .eq("user_id", user.id)
      .maybeSingle(); // don't crash if no record yet

    if (prefsErr && prefsErr.code !== "PGRST116") throw prefsErr;

    const context = { ...((prefs?.context as Record<string, unknown>) || {}), avatar_url: avatarUrl };

    await admin
      .from("user_preferences")
      .upsert({
        user_id: user.id,
        enabled_questions: prefs?.enabled_questions || [],
        context,
        onboarding_completed: prefs?.onboarding_completed ?? true,
        updated_at: new Date().toISOString(),
      });

    return NextResponse.json({ avatar_url: avatarUrl });
  } catch (error) {
    console.error("POST /api/profile/avatar error:", error);
    return NextResponse.json(
      { error: "Erro ao enviar foto", detail: String(error) },
      { status: 500 }
    );
  }
}
