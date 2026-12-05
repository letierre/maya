import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { syncCheckInField } from "@/lib/checkin-sync";
import { NextRequest, NextResponse } from "next/server";

// GET /api/agenda?date=YYYY-MM-DD  OR  /api/agenda?from=YYYY-MM-DD&to=YYYY-MM-DD
export async function GET(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  if (!date && !(from && to)) {
    return NextResponse.json({ error: "date ou from+to obrigatório" }, { status: 400 });
  }

  const admin = getSupabaseAdmin();
  let query = admin
    .from("agenda_items")
    .select("*")
    .eq("user_id", user.id);

  if (from && to) {
    query = query.gte("date", from).lte("date", to);
  } else if (date) {
    query = query.eq("date", date);
  }

  query = query.order("date", { ascending: true })
    .order("start_time", { ascending: true, nullsFirst: false })
    .order("position", { ascending: true });

  const { data, error } = await query;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data || []);
}

// POST /api/agenda
export async function POST(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const body = await req.json();
  const admin = getSupabaseAdmin();

  const { data, error } = await admin
    .from("agenda_items")
    .insert({
      user_id: user.id,
      title: body.title,
      item_type: body.item_type || "tarefa",
      date: body.date,
      start_time: body.start_time || null,
      end_time: body.end_time || null,
      priority: body.priority || "importante_nao_urgente",
      emoji: body.emoji || null,
      area: body.area || null,
      status: body.status || "pendente",
      description: body.description || null,
      color: body.color || null,
      repeat_type: body.repeat_type || "none",
      repeat_until: body.repeat_until || null,
      excluded: body.excluded || false,
      show_in_hub: body.show_in_hub ?? true,
      notify_minutes: body.notify_minutes || null,
      due_date: body.due_date || null,
      linked_goal_id: body.linked_goal_id || null,
      linked_action_id: body.linked_action_id || null,
      linked_weekly_task_id: body.linked_weekly_task_id || null,
      position: body.position || 0,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Se concluiu um item vinculado a meta, sincroniza check-in em tempo real
  // (mesmo tratamento do PATCH — ocorrências avulsas de itens repetidos entram aqui).
  if (data.linked_goal_id && data.status === "concluida" && data.date) {
    syncCheckInField(user.id, data.date, "worked_on_goals", true).catch(() => {});
  }

  return NextResponse.json(data, { status: 201 });
}

// PATCH /api/agenda — update status, title, etc.
export async function PATCH(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const body = await req.json();
  if (!body.id) return NextResponse.json({ error: "id obrigatório" }, { status: 400 });

  const admin = getSupabaseAdmin();
  const updates: Record<string, unknown> = {};
  if (body.title !== undefined) updates.title = body.title;
  if (body.status !== undefined) updates.status = body.status;
  if (body.start_time !== undefined) updates.start_time = body.start_time;
  if (body.end_time !== undefined) updates.end_time = body.end_time;
  if (body.priority !== undefined) updates.priority = body.priority;
  if (body.emoji !== undefined) updates.emoji = body.emoji;
  if (body.area !== undefined) updates.area = body.area;
  if (body.date !== undefined) updates.date = body.date;
  if (body.item_type !== undefined) updates.item_type = body.item_type;
  if (body.position !== undefined) updates.position = body.position;
  if (body.description !== undefined) updates.description = body.description;
  if (body.color !== undefined) updates.color = body.color;
  if (body.repeat_type !== undefined) updates.repeat_type = body.repeat_type;
  if (body.repeat_until !== undefined) updates.repeat_until = body.repeat_until;
  if (body.excluded !== undefined) updates.excluded = body.excluded;
  if (body.show_in_hub !== undefined) updates.show_in_hub = body.show_in_hub;
  if (body.notify_minutes !== undefined) updates.notify_minutes = body.notify_minutes;
  if (body.due_date !== undefined) updates.due_date = body.due_date;
  if (body.linked_goal_id !== undefined) updates.linked_goal_id = body.linked_goal_id;
  if (body.linked_action_id !== undefined) updates.linked_action_id = body.linked_action_id;
  if (body.linked_weekly_task_id !== undefined) updates.linked_weekly_task_id = body.linked_weekly_task_id;
  updates.updated_at = new Date().toISOString();

  const { data, error } = await admin
    .from("agenda_items")
    .update(updates)
    .eq("id", body.id)
    .eq("user_id", user.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Se concluiu um item vinculado a meta, sincroniza check-in em tempo real
  if (data.linked_goal_id && data.status === "concluida" && data.date) {
    syncCheckInField(user.id, data.date, "worked_on_goals", true).catch(() => {});
  }

  return NextResponse.json(data);
}

// DELETE /api/agenda?id=...
export async function DELETE(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const scope = searchParams.get("scope");
  const title = searchParams.get("title");
  if (!id) return NextResponse.json({ error: "id obrigatório" }, { status: 400 });

  const admin = getSupabaseAdmin();

  // "Excluir todos" de uma repetição: remove a regra original + ocorrências
  // avulsas (concluídas/excluídas) com o mesmo título E horário do usuário.
  // Incluir o horário evita apagar uma série diferente que por acaso tenha o
  // mesmo título (ex.: dois "HIVETIRE" em horários distintos).
  if (scope === "all" && title) {
    const start_time = searchParams.get("start_time");
    const end_time = searchParams.get("end_time");
    let q = admin
      .from("agenda_items")
      .delete()
      .eq("user_id", user.id)
      .eq("title", title);
    if (start_time) q = q.eq("start_time", start_time);
    else q = q.is("start_time", null);
    if (end_time) q = q.eq("end_time", end_time);
    else q = q.is("end_time", null);
    const { error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  }

  // "Desmarcar" uma ocorrência avulsa de item repetido: remove o registro
  // standalone (repeat_type = none) daquela data/horário, voltando ao "pendente"
  // da série original — em vez de criar um segundo registro concorrente.
  if (scope === "occurrence" && title) {
    const date = searchParams.get("date");
    const start_time = searchParams.get("start_time");
    const end_time = searchParams.get("end_time");
    let q = admin
      .from("agenda_items")
      .delete()
      .eq("user_id", user.id)
      .eq("title", title)
      .eq("repeat_type", "none");
    if (date) q = q.eq("date", date);
    if (start_time) q = q.eq("start_time", start_time);
    else q = q.is("start_time", null);
    if (end_time) q = q.eq("end_time", end_time);
    else q = q.is("end_time", null);
    const { error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  }

  const { error } = await admin
    .from("agenda_items")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
