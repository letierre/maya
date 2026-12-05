import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { sendPushToUser } from "@/lib/push-send";
import { NextRequest, NextResponse } from "next/server";

// POST /api/admin/users/[id]/push — envia uma notificação push manual para
// todas as assinaturas push de um usuário (admin only).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { data: role } = await admin.from("user_roles").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (!role?.is_admin) return NextResponse.json({ error: "Acesso negado" }, { status: 403 });

  const { id } = await params;

  const body = await req.json().catch(() => ({}));
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, 120) : "";
  const message = typeof body?.body === "string" ? body.body.trim().slice(0, 300) : "";
  if (!title || !message) {
    return NextResponse.json({ error: "Título e mensagem são obrigatórios" }, { status: 400 });
  }

  const sent = await sendPushToUser(id, { title, body: message, tag: "admin-manual" });

  if (sent === 0) {
    return NextResponse.json({ error: "Nenhuma assinatura push encontrada para este usuário." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, sent });
}
