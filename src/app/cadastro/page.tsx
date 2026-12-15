"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useTranslation } from "@/lib/useTranslation";
import { captureAttribution } from "@/lib/attribution";

const P = "#7C5CFF";
const PB = "1px solid oklch(0.5 0.12 270 / .15)";

const pageWrap: React.CSSProperties = {
  minHeight: "100dvh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "24px 20px",
  background: "oklch(0.12 0.012 270)",
  fontFamily: "var(--font-sans)",
};

const cardStyle: React.CSSProperties = {
  background: "oklch(0.16 0.012 270 / .85)",
  backdropFilter: "blur(12px)",
  borderRadius: 24,
  border: PB,
  padding: "32px 28px",
  width: "100%",
  maxWidth: 420,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  height: 44,
  borderRadius: 11,
  border: PB,
  background: "oklch(0.14 0.012 270)",
  padding: "0 14px",
  fontSize: 14,
  fontFamily: "var(--font-sans)",
  color: "var(--foreground)",
  outline: "none",
  boxSizing: "border-box",
};

const btnPrimary: React.CSSProperties = {
  width: "100%",
  height: 48,
  borderRadius: 13,
  border: 0,
  background: P,
  color: "#fff",
  fontSize: 15,
  fontWeight: 700,
  fontFamily: "var(--font-sans)",
  cursor: "pointer",
  transition: "opacity .15s",
};

// Cadastro freemium: cria a conta (email confirmado) e entra direto — sem OTP.
// O trial de 7 dias começa no fim do onboarding.
export default function CadastroPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Captura UTM/click caso chegue direto no /cadastro (sem passar na landing).
  useEffect(() => {
    captureAttribution();
  }, []);

  const handleCadastro = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    const json = await res.json();

    if (!res.ok) {
      setError(
        json.error === "already_exists"
          ? t("otp_email_existe")
          : json.error === "weak_password"
          ? t("cd_min_6")
          : json.error ?? t("lg_erro_generico")
      );
      setLoading(false);
      return;
    }

    // Conta criada (email já confirmado) — auto-login e segue pro onboarding.
    const supabase = createClient();
    const { error: loginError } = await supabase.auth.signInWithPassword({ email, password });
    if (loginError) {
      setError(loginError.message);
      setLoading(false);
      return;
    }
    router.push("/onboarding");
  };

  return (
    <div style={pageWrap}>
      <div style={cardStyle}>
        <div style={{ textAlign: "center", marginBottom: 22 }}>
          <div style={{ fontSize: 42, marginBottom: 10 }}>🌱</div>
          <h1 style={{ margin: "0 0 6px", fontSize: 22, fontWeight: 800, letterSpacing: "-0.025em", color: "var(--foreground)" }}>
            {t("cd_criar_conta_titulo")}
          </h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted-foreground)", lineHeight: 1.5 }}>
            {t("cd_subtitulo")}
          </p>
        </div>

        <form onSubmit={handleCadastro} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <input
            type="text"
            placeholder={t("cd_nome")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            style={inputStyle}
          />
          <input
            type="email"
            placeholder={t("lg_email")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            autoFocus
            style={inputStyle}
          />
          <input
            type="password"
            placeholder={t("lg_senha")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
            style={inputStyle}
          />
          <p style={{ margin: "-4px 2px 0", fontSize: 11.5, color: "var(--muted-foreground)" }}>
            {t("cd_min_6")}
          </p>

          {error && (
            <p style={{ margin: 0, fontSize: 13, color: "oklch(.5 .15 15)", background: "oklch(.55 .1 15 / .1)", padding: "10px 14px", borderRadius: 10 }}>
              {error}
            </p>
          )}

          <button type="submit" disabled={loading} style={{ ...btnPrimary, opacity: loading ? 0.6 : 1, marginTop: 4 }}>
            {loading ? t("cd_criando") : t("cd_criar_conta_gratis")}
          </button>

          <p style={{ margin: 0, textAlign: "center", fontSize: 13, color: "var(--muted-foreground)" }}>
            {t("cd_ja_tem_conta")}{" "}
            <Link href="/login" style={{ color: P, fontWeight: 700, textDecoration: "none" }}>
              {t("lg_entrar")}
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
