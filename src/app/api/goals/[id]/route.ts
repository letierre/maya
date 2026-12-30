import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { data: goal, error } = await admin
    .from("goals")
    .select(`*, goal_stages(*, goal_actions(*))`)
    .eq("id", id)
    .eq("user_id", user.id)
    .order("position", { foreignTable: "goal_stages", ascending: true })
    .order("created_at", { foreignTable: "goal_stages.goal_actions", ascending: true })
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 404 });
  return NextResponse.json(goal);
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const body = await req.json();
  const admin = getSupabaseAdmin();

  // Se a visão vinculada está mudando, valida que ela pertence ao usuário e é da
  // mesma área da meta (protege contra IDOR e mantém a hierarquia visão→meta).
  if (body.linked_vision_id) {
    const { data: vision } = await admin
      .from("area_visions")
      .select("id, area")
      .eq("id", body.linked_vision_id)
      .eq("user_id", user.id)
      .single();
    if (!vision) {
      return NextResponse.json({ error: "Visão inválida" }, { status: 400 });
    }
    const { data: current } = await admin
      .from("goals")
      .select("area")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();
    if (current && vision.area !== current.area) {
      return NextResponse.json({ error: "Visão inválida para esta área" }, { status: 400 });
    }
  }

  const { data: goal, error } = await admin
    .from("goals")
    .update({ ...body, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(goal);
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { error } = await admin
    .from("goals")
    .update({ status: "arquivada", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
