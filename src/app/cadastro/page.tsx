"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type { CSSProperties } from "react";
import { loadStripe } from "@stripe/stripe-js";
import {
  Elements,
  CardNumberElement,
  CardExpiryElement,
  CardCvcElement,
  useStripe,
  useElements,
} from "@stripe/react-stripe-js";
import { createClient } from "@/lib/supabase/client";
import { useTranslation } from "@/lib/useTranslation";
import { captureAttribution, getAttribution } from "@/lib/attribution";
import { MayaAvatar } from "@/components/MayaAvatar";
import { Eye, EyeOff } from "lucide-react";

const P = "#7C5CFF";
const PB = "1px solid oklch(0.5 0.12 270 / .15)";

const pk = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = pk ? loadStripe(pk) : null;

const pageWrap: CSSProperties = {
  minHeight: "100dvh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "24px 20px",
  background: "oklch(0.12 0.012 270)",
  fontFamily: "var(--font-sans)",
};

const cardStyle: CSSProperties = {
  background: "oklch(0.16 0.012 270 / .85)",
  backdropFilter: "blur(12px)",
  borderRadius: 24,
  border: PB,
  padding: "32px 28px",
  width: "100%",
  maxWidth: 420,
};

const labelStyle: CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 700,
  marginBottom: 6,
  textTransform: "uppercase",
  letterSpacing: ".05em",
  color: "var(--muted-foreground)",
};

const inputStyle: CSSProperties = {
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

const stripeField: CSSProperties = {
  borderRadius: 11,
  border: PB,
  background: "oklch(0.14 0.012 270)",
  padding: "13px 14px",
};

const btnPrimary: CSSProperties = {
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

const cardElementStyle = {
  base: {
    color: "#e0d6ff",
    fontFamily: "'Inter', -apple-system, sans-serif",
    fontSize: "14px",
    "::placeholder": { color: "#8a80a8" },
  },
  invalid: { color: "#f87171" },
};

function CadastroForm() {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useTranslation();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [numberComplete, setNumberComplete] = useState(false);
  const [expiryComplete, setExpiryComplete] = useState(false);
  const [cvcComplete, setCvcComplete] = useState(false);

  const plan = params.get("plan") === "annual" ? "annual" : "monthly";

  // Captura UTM/click caso chegue direto no /cadastro (sem passar pela landing).
  useEffect(() => {
    captureAttribution();
  }, []);

  const accountReady = name.trim() !== "" && email.trim() !== "" && password.length >= 6;
  const cardComplete = numberComplete && expiryComplete && cvcComplete;
  const canSubmit = accountReady && cardComplete && !loading;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setLoading(true);
    setError("");

    // Tokeniza número + validade + CVC direto na Stripe (nunca passam pelo servidor).
    const cardNumber = elements.getElement(CardNumberElement);
    if (!cardNumber) {
      setError(t("lg_erro_generico"));
      setLoading(false);
      return;
    }

    const { error: pmError, paymentMethod } = await stripe.createPaymentMethod({
      type: "card",
      card: cardNumber,
    });
    if (pmError || !paymentMethod) {
      setError(pmError?.message ?? t("lg_erro_generico"));
      setLoading(false);
      return;
    }

    const utm = getAttribution();
    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, payment_method_id: paymentMethod.id, plan, utm }),
    });
    const json = await res.json();

    if (!res.ok) {
      setError(
        json.error === "already_exists"
          ? t("otp_email_existe")
          : json.error === "weak_password"
          ? t("cd_min_6")
          : json.error === "invalid_email"
          ? t("lg_erro_generico")
          : json.error ?? t("lg_erro_generico")
      );
      setLoading(false);
      return;
    }

    // Conta criada + assinatura em trial — auto-login e segue pro onboarding.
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
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 10 }}>
            <MayaAvatar state="idle" size={64} />
          </div>
          <h1 style={{
            margin: "0 0 4px", fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1.1,
            background: "linear-gradient(135deg, #C4B5FD 0%, #A78BFA 50%, #7C5CFF 100%)",
            WebkitBackgroundClip: "text", backgroundClip: "text",
            WebkitTextFillColor: "transparent", color: "transparent",
          }}>
            Maya
          </h1>
          <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "var(--muted-foreground)", lineHeight: 1.5 }}>
            {t("cd_subtitulo")}
          </p>
          <div style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "6px 14px", borderRadius: 9999,
            background: "oklch(0.5 0.12 270 / .14)",
            border: "1px solid oklch(0.5 0.12 270 / .35)",
            fontSize: 13, fontWeight: 700, color: "#C4B5FD",
          }}>
            <span aria-hidden>🎁</span> {t("cd_7_dias_gratis")}
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label style={labelStyle}>{t("cd_nome")}</label>
            <input
              type="text"
              placeholder={t("cd_nome_placeholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              style={inputStyle}
            />
          </div>
          <div>
            <label style={labelStyle}>{t("lg_email")}</label>
            <input
              type="email"
              placeholder="seu@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
              autoFocus
              style={inputStyle}
            />
          </div>
          <div>
            <label style={labelStyle}>{t("lg_senha")}</label>
            <div style={{ position: "relative" }}>
              <input
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                style={{ ...inputStyle, paddingRight: 44 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? t("cd_esconder_senha") : t("cd_ver_senha")}
                style={{
                  position: "absolute",
                  right: 6,
                  top: "50%",
                  transform: "translateY(-50%)",
                  width: 32,
                  height: 32,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: 0,
                  background: "transparent",
                  color: "var(--muted-foreground)",
                  cursor: "pointer",
                }}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <p style={{ margin: "-4px 2px 0", fontSize: 11.5, color: "var(--muted-foreground)" }}>
            {t("cd_min_6")}
          </p>

          {accountReady && (
            <>
              <div>
                <label style={labelStyle}>{t("cd_cartao_numero")}</label>
                <div style={stripeField}>
                  <CardNumberElement
                    options={{ style: cardElementStyle, disableLink: true }}
                    onChange={(e) => setNumberComplete(e.complete)}
                  />
                </div>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>{t("cd_cartao_validade")}</label>
                  <div style={stripeField}>
                    <CardExpiryElement
                      options={{ style: cardElementStyle }}
                      onChange={(e) => setExpiryComplete(e.complete)}
                    />
                  </div>
                </div>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>{t("cd_cartao_cvc")}</label>
                  <div style={stripeField}>
                    <CardCvcElement
                      options={{ style: cardElementStyle }}
                      onChange={(e) => setCvcComplete(e.complete)}
                    />
                  </div>
                </div>
              </div>
              <p style={{ margin: "-4px 2px 0", fontSize: 11.5, color: "var(--muted-foreground)", lineHeight: 1.5 }}>
                🔒 {t("cd_cartao_nota")}
              </p>
            </>
          )}

          {error && (
            <p style={{ margin: 0, fontSize: 13, color: "oklch(.5 .15 15)", background: "oklch(.55 .1 15 / .1)", padding: "10px 14px", borderRadius: 10 }}>
              {error}
            </p>
          )}

          {accountReady && (
            <button type="submit" disabled={!canSubmit} style={{ ...btnPrimary, opacity: canSubmit ? 1 : 0.6, marginTop: 4 }}>
              {loading ? t("cd_criando") : t("cd_criar_conta_gratis")}
            </button>
          )}

          <p style={{ margin: 0, textAlign: "center", fontSize: 13, color: "var(--muted-foreground)" }}>
            {t("cd_ja_tem_conta")}{" "}
            <Link href="/login" style={{ color: P, fontWeight: 700, textDecoration: "none" }}>
              {t("lg_entrar")}
            </Link>
          </p>
        </form>

        <div style={{ marginTop: 20, textAlign: "center", fontSize: 12, color: "var(--muted-foreground)", lineHeight: 1.7 }}>
          <p style={{ margin: 0 }}>
            <Link href="/termos" style={{ color: "var(--muted-foreground)", textDecoration: "underline" }}>{t("cd_termos")}</Link>
            {" · "}
            <Link href="/privacidade" style={{ color: "var(--muted-foreground)", textDecoration: "underline" }}>{t("cd_privacidade")}</Link>
          </p>
          <p style={{ margin: "4px 0 0" }}>📱 {t("cd_app_note")}</p>
        </div>
      </div>
    </div>
  );
}

export default function CadastroPage() {
  if (!stripePromise) {
    return (
      <div style={pageWrap}>
        <div style={{ ...cardStyle, textAlign: "center" }}>
          <p style={{ margin: 0, color: "var(--muted-foreground)", fontSize: 14 }}>
            Pagamento em configuração. Volte em instantes.
          </p>
        </div>
      </div>
    );
  }
  return (
    <Elements stripe={stripePromise} options={{ appearance: { theme: "night" } }}>
      <Suspense fallback={null}>
        <CadastroForm />
      </Suspense>
    </Elements>
  );
}
