import crypto from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { sendAccessEmail } from "@/lib/email";
import { logError } from "@/lib/error-log";

// Gera uma senha aleatória legível (sem caracteres ambíguos) para o primeiro acesso.
export function generatePassword(len = 12): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(len);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

// Busca o id do usuário por email (listUsers paginado). Usado p/ idempotência na
// criação de conta — um retry do webhook não pode criar duplicado.
export async function findUserIdByEmail(
  admin: ReturnType<typeof getSupabaseAdmin>,
  email: string
): Promise<string | null> {
  const target = email.toLowerCase();
  for (let page = 1; page <= 10; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    const users = data?.users ?? [];
    const found = users.find((u) => (u.email ?? "").toLowerCase() === target);
    if (found) return found.id;
    if (users.length < 1000) break;
  }
  return null;
}

// Provisiona a conta pós-pagamento: cria o usuário no Supabase (idempotente por
// email) e envia o email de acesso. Compartilhado entre Stripe (internacional)
// e Kiwify (Brasil) — "pagou → cria conta + email" é a mesma regra nos dois.
export async function provisionAccount(params: {
  email: string;
  name?: string | null;
  loginUrl: string;
}): Promise<{ userId: string; createdNewUser: boolean }> {
  const admin = getSupabaseAdmin();
  const email = params.email.trim().toLowerCase();

  const existing = await findUserIdByEmail(admin, email);
  if (existing) return { userId: existing, createdNewUser: false };

  const password = generatePassword();
  const name = params.name?.trim().slice(0, 80) || undefined;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    ...(name ? { user_metadata: { name } } : {}),
  });
  if (createErr || !created.user) {
    console.error("provision: falha ao criar conta:", createErr);
    throw createErr ?? new Error("Falha ao criar conta");
  }

  // Fire-and-forget: não derruba o webhook se o email falhar.
  sendAccessEmail({ to: email, password, loginUrl: params.loginUrl }).catch((e) => {
    logError({ path: "provision-access-email", message: String(e) });
  });

  return { userId: created.user.id, createdNewUser: true };
}
