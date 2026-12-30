import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

export async function GET() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { data: goals, error } = await admin
    .from("goals")
    .select(`*, goal_stages(*, goal_actions(*))`)
    .eq("user_id", user.id)
    .neq("status", "arquivada")
    .order("created_at", { ascending: true })
    .order("position", { foreignTable: "goal_stages", ascending: true })
    .order("created_at", { foreignTable: "goal_stages.goal_actions", ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(goals ?? []);
}

export async function POST(req: Request) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const body = await req.json();
  const { title, description, why_it_matters, area, year, linked_vision_id,
          target_date, guardian_name, guardian_contact, reward, punishment,
          first_stage, source } = body;

  if (!title || !why_it_matters || !area || !year || !linked_vision_id) {
    return NextResponse.json({ error: "Campos obrigatórios ausentes" }, { status: 400 });
  }

  const admin = getSupabaseAdmin();

  // A meta anual precisa pertencer a uma visão de 5 anos da MESMA área (e do
  // próprio usuário — protege contra IDOR).
  const { data: vision } = await admin
    .from("area_visions")
    .select("id, area")
    .eq("id", linked_vision_id)
    .eq("user_id", user.id)
    .single();
  if (!vision || vision.area !== area) {
    return NextResponse.json({ error: "Visão inválida para esta área" }, { status: 400 });
  }

  // Check active goal limit (max 5)
  const { count } = await admin
    .from("goals")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("status", "ativa");

  if ((count ?? 0) >= 5) {
    return NextResponse.json({ error: "Limite de 5 metas ativas atingido" }, { status: 400 });
  }

  const { data: goal, error } = await admin
    .from("goals")
    .insert({
      user_id: user.id,
      title, description, why_it_matters, type: "destino", area,
      year: year ?? null,
      linked_vision_id: linked_vision_id ?? null,
      target_date: target_date || null,
      guardian_name: guardian_name || null,
      guardian_contact: guardian_contact || null,
      reward: reward || null,
      punishment: punishment || null,
      source: source || "metas",
    })
    .select()
    .single();

  if (error || !goal) return NextResponse.json({ error: error?.message }, { status: 500 });

  // Create first stage if provided
  if (first_stage) {
    await admin.from("goal_stages").insert({
      goal_id: goal.id,
      title: first_stage,
      position: 0,
    });
  }

  return NextResponse.json(goal, { status: 201 });
}
