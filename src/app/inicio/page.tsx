"use client";

import { useEffect } from "react";
import { useTranslation } from "@/lib/useTranslation";
import { captureAttribution } from "@/lib/attribution";

// Landing orgânica (entrada freemium, separada do quiz). Rota pública em /inicio:
// captura UTM/click na primeira entrada (persiste p/ o onboarding) e leva ao
// cadastro grátis (7 dias sem cartão).

export default function InicioPage() {
  const { t } = useTranslation();

  useEffect(() => {
    captureAttribution();
  }, []);

  const features = [
    { emoji: "💜", tKey: "lp_feat1_t", dKey: "lp_feat1_d" },
    { emoji: "📊", tKey: "lp_feat2_t", dKey: "lp_feat2_d" },
    { emoji: "🌙", tKey: "lp_feat3_t", dKey: "lp_feat3_d" },
    { emoji: "🎯", tKey: "lp_feat4_t", dKey: "lp_feat4_d" },
    { emoji: "📅", tKey: "lp_feat5_t", dKey: "lp_feat5_d" },
    { emoji: "✍️", tKey: "lp_feat6_t", dKey: "lp_feat6_d" },
  ];

  return (
    <main style={{
      minHeight: "100dvh",
      background: "linear-gradient(180deg, oklch(0.12 0.012 270) 0%, oklch(0.16 0.015 270) 100%)",
      fontFamily: "var(--font-sans)",
      color: "#e0d6ff",
      overflowX: "hidden",
    }}>
      <div style={{ maxWidth: 460, margin: "0 auto", padding: "60px 26px 88px" }}>

        {/* ── Hero ──────────────────────────────────────────────── */}
        <div style={{ textAlign: "center", marginBottom: 44 }}>
          <div style={{
            width: 200, height: 200, margin: "0 auto 14px",
            position: "relative", display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <img src="/maya-avatar.webp" alt="Maya"
              style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: "block" }} />
            <div style={{
              position: "absolute", bottom: 0, left: 0, right: 0, height: "30%",
              background: "linear-gradient(to bottom, transparent 0%, oklch(0.12 0.012 270) 100%)",
              pointerEvents: "none",
            }} />
          </div>

          <h1 style={{
            margin: "0 0 14px",
            fontSize: 34, fontWeight: 800,
            letterSpacing: "-0.03em", lineHeight: 1.12,
            background: "linear-gradient(135deg, #A78BFA, #5EEAD4)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}>
            Maya
          </h1>

          <p style={{
            margin: "0 0 6px",
            fontSize: 15.5,
            color: "#e0d6ff",
            lineHeight: 1.65, fontWeight: 500,
          }}>
            {t("lp_hero")}
          </p>
        </div>

        {/* ── Feature grid ──────────────────────────────────────── */}
        <div style={{
          display: "grid", gridTemplateColumns: "1fr 1fr",
          gap: 10, marginBottom: 28,
        }}>
          {features.map(({ emoji, tKey, dKey }) => (
            <div key={tKey} style={{
              background: "oklch(0.18 0.015 270 / .7)",
              backdropFilter: "blur(12px)",
              borderRadius: 18,
              padding: "18px 15px",
              border: "1px solid oklch(0.58 0.18 270 / .15)",
              boxShadow: "0 1px 3px oklch(.2 .04 270 / .05)",
            }}>
              <div style={{ fontSize: 27, lineHeight: 1, marginBottom: 9 }}>{emoji}</div>
              <p style={{ margin: "0 0 4px", fontSize: 13, fontWeight: 700, color: "#e0d6ff" }}>{t(tKey)}</p>
              <p style={{
                margin: 0, fontSize: 11.5,
                color: "var(--muted-foreground)",
                lineHeight: 1.45,
              }}>{t(dKey)}</p>
            </div>
          ))}
        </div>

        {/* ── Trust strip ───────────────────────────────────────── */}
        <div style={{
          display: "flex", justifyContent: "center",
          gap: 20, marginBottom: 28,
          fontSize: 12, color: "var(--muted-foreground)",
          fontWeight: 600, letterSpacing: ".02em",
        }}>
          <span>{t("lp_privacidade")}</span>
          <span>·</span>
          <span>{t("lp_7_dias")}</span>
          <span>·</span>
          <span>📱 PWA</span>
        </div>

        {/* ── CTAs ──────────────────────────────────────────────── */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <a
            href="/cadastro"
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              height: 54, borderRadius: 16,
              background: "linear-gradient(135deg, #7C5CFF, #A78BFA)",
              color: "#fff",
              fontSize: 15.5, fontWeight: 700, letterSpacing: "-0.01em",
              textDecoration: "none",
              boxShadow: "0 4px 18px -4px oklch(.55 .2 270 / .5)",
              transition: "opacity .15s ease",
            }}
          >
            {t("lp_comecar")}
          </a>
          <a
            href="/login"
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              height: 48, borderRadius: 14,
              background: "oklch(0.18 0.015 270 / .52)",
              backdropFilter: "blur(8px)",
              border: "1px solid oklch(.58 .18 270 / .2)",
              fontSize: 14, fontWeight: 500,
              color: "#e0d6ff",
              textDecoration: "none",
            }}
          >
            {t("lp_ja_tenho")}
          </a>
        </div>

      </div>
    </main>
  );
}
